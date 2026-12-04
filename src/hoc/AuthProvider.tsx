import { exchangeDimoToken } from '@/actions/dimoAuth';
import { getConsoleUser } from '@/actions/user';
import { AuthContext, type SignInResult } from '@/context/AuthContext';
import type { SignedInAccount } from '@/services/consoleSignIn';
import {
  AccountNotDeployedError,
  NoAccountForEmailError,
  UnknownPasskeyError,
} from '@/services/emailCodeErrors';
import { isLive, onSessionChange, readSession } from '@/utils/globalAccountSession';
import config from '@/config';
import React, { ComponentType, useEffect, useRef } from 'react';
import { decodeJwtToken } from '@/utils/middlewareUtils';
import { useRouter } from 'next/navigation';
import { useMixPanel } from '@/hooks/useMixPanel';
import { queryClient } from '@/hoc/QueryProvider';
import { createOAuthState, takeOAuthState } from '@/utils/oauthState';
import { whenIdle } from '@/utils/whenIdle';
import type { SignupPasskey } from '@dimo-network/transactions/accounts';

// The sign-in steps bring the wallet stack (Turnkey, ZeroDev, viem: about 300 KB
// gzipped), which the sign-in and sign-up pages don't need to show themselves.
// They load once the page is idle; a step asked for sooner waits for them.
const signInSteps = () => import('@/services/consoleSignIn');

// A session with less left than this is not worth retrying a deploy with.
const MIN_SESSION_SECONDS = 60;

const preloadWhenIdle = () =>
  whenIdle(() => void signInSteps().catch(() => undefined), {
    timeout: 2_000,
    fallback: 1_000,
  });

// Every sign-in and sign-up is accounts v2's: an emailed code first (a new
// email signs up with that code), or a passkey with no email at all. Nothing
// looks the email up before the code.
export const withAuth = <P extends object>(WrappedComponent: ComponentType<P>) => {
  const HOC: React.FC<P> = (props) => {
    const router = useRouter();
    const { trackEvent } = useMixPanel();
    // The email the code screens and sign-up are for. A ref: the steps below
    // run from effects mounted once.
    const email = useRef('');
    const setEmail = (next: string) => {
      email.current = next;
    };
    // Set once this tab stores a session itself: sign-up goes on to ask for
    // company details on this page, and coming back to the tab must not skip
    // them by following that session to /app.
    const signedInHere = useRef(false);

    // A sign-in or sign-up whose account couldn't be deployed, for retryDeploy:
    // the same session, so no second code, prompt or sign-up. In memory only.
    const pendingDeploy = useRef<{
      signedIn: SignedInAccount;
      method: 'Passkey' | 'OTP';
      consoleUser?: { exists: boolean; currentWallet: `0x${string}` | null };
    } | null>(null);

    // Every sign-in and sign-up ends here. The account's smart account is
    // deployed first when it isn't (DIMO auth must not rely on an undeployed
    // kernel's signature); a failed deploy throws AccountNotDeployedError and
    // nothing else runs. Then the DIMO token for the account's wallet, the
    // console account made or completed (console-api, by email only), the
    // cookies and the shared session.
    const signIn = async (
      signedIn: SignedInAccount,
      method: 'Passkey' | 'OTP',
      consoleUser?: { exists: boolean; currentWallet: `0x${string}` | null },
    ): Promise<SignInResult> => {
      const { credential, account, deployed } = signedIn;
      const { ensureAccountDeployed, signIntoDimo, storeConsoleSession } =
        await signInSteps();
      try {
        await ensureAccountDeployed(credential.session, deployed);
      } catch (error) {
        if (error instanceof AccountNotDeployedError) {
          pendingDeploy.current = { signedIn, method, consoleUser };
        }
        throw error;
      }
      pendingDeploy.current = null;
      const { exists, currentWallet } =
        consoleUser ?? (await getConsoleUser(account.email));
      const { token, newWalletAddress } = await signIntoDimo({
        account,
        credential,
        currentWalletValue: currentWallet,
        existsOnDevConsole: exists,
      });

      await storeConsoleSession({
        account,
        credential,
        accessToken: token.access_token,
        // A new session starts with an empty query cache: the user and team
        // queries are not keyed by account, and a session that ended without a
        // logout (it expired) leaves the last person's data in this tab. Stored
        // developer JWTs and the active team are kept only for the same account.
        beforeWrite: () => {
          queryClient.clear();
          signedInHere.current = true;
        },
      });

      trackEvent('Sign In', {
        'distinct_id': newWalletAddress,
        'Sign In Method': method,
      });
      return { status: 'signed-in', newWalletAddress, newConsoleUser: !exists };
    };

    // Passkey sign-in on any device: no email; the passkey's account is
    // accounts' answer for its session.
    const loginWithPasskey = async (): Promise<SignInResult> => {
      const { passkeySignIn } = await signInSteps();
      let signedIn: SignedInAccount;
      try {
        signedIn = await passkeySignIn();
      } catch (error) {
        if (error instanceof UnknownPasskeyError) return { status: 'unknown-passkey' };
        throw error;
      }
      return signIn(signedIn, 'Passkey');
    };

    // After AccountNotDeployedError: the deploy again, with the same session,
    // then the rest of the sign-in. A session too near its end starts over.
    const retryDeploy = async (): Promise<SignInResult> => {
      const pending = pendingDeploy.current;
      if (!pending) throw new Error('No sign-in waits for its deploy');
      if (pending.signedIn.credential.expiry - Date.now() / 1000 < MIN_SESSION_SECONDS) {
        pendingDeploy.current = null;
        throw new Error('The session ended before its account was deployed');
      }
      return signIn(pending.signedIn, pending.method, pending.consoleUser);
    };

    const beginOtpLogin = async () => {
      if (!email.current) throw new Error('No email to send a code to');
      const { sendEmailCode } = await signInSteps();
      return sendEmailCode(email.current);
    };

    const completeOtpLogin = async ({
      otp,
      otpId,
    }: {
      otp: string;
      otpId: string;
    }): Promise<SignInResult> => {
      const current = email.current;
      if (!current) return { status: 'wrong-code' };
      const { emailCodeSignIn, forgetProvenCode } = await signInSteps();
      let signedIn: SignedInAccount | null;
      try {
        signedIn = await emailCodeSignIn({ email: current, otpId, otp });
      } catch (error) {
        if (!(error instanceof NoAccountForEmailError)) throw error;
        // A proven email with no DIMO account. With a console account it is
        // one from before global accounts: support restores it, and it gets no
        // sign-up. Otherwise it is someone new.
        const { exists } = await getConsoleUser(current);
        if (!exists) return { status: 'no-account' };
        await forgetProvenCode(current);
        return { status: 'needs-support' };
      }
      if (!signedIn) return { status: 'wrong-code' };
      return signIn(signedIn, 'OTP');
    };

    const hasProvenCode = async () => {
      if (!email.current) return false;
      const steps = await signInSteps();
      return steps.hasProvenCode(email.current);
    };

    // A new email, after its code: the account (with the passkey when one was
    // made), then the console account.
    const signUpWithProvenCode = async ({
      passkey,
    }: {
      passkey?: SignupPasskey;
    }): Promise<SignInResult> => {
      const { emailCodeSignUp } = await signInSteps();
      const signedUp = await emailCodeSignUp(
        passkey ? { email: email.current, passkey } : { email: email.current },
      );
      return signIn(signedUp, passkey ? 'Passkey' : 'OTP', {
        exists: false,
        currentWallet: null,
      });
    };

    const handleExternalAuth = (provider: string) => {
      const state = createOAuthState();
      if (!state) {
        console.error('Sign-in with an external provider needs sessionStorage');
        return;
      }
      const url = `${process.env.NEXT_PUBLIC_DIMO_AUTH_URL}/auth/${provider}?client_id=developer-platform&redirect_uri=${config.frontendUrl}sign-in&response_type=code&scope=openid profile email&state=${state}`;
      trackEvent('Sign In Attempt', {
        'type': 'External Auth',
        'Sign In Method': provider,
      });
      window.location.href = url;
    };

    const completeExternalAuth = async (
      code: string,
      state: string | null,
    ): Promise<{ success: boolean; email: string }> => {
      if (!takeOAuthState(state)) return { success: false, email: '' };
      const token = await exchangeDimoToken(code);
      const payload = await decodeJwtToken(token.access_token);
      const { email } = payload;
      return { success: true, email: email as string };
    };

    const loadUserInformation = async (): Promise<boolean> => {
      const session = readSession();

      if (!session) {
        return false;
      }

      // An expired session is left alone: tabs still open on the console offer
      // to sign in again with it (SessionExpiredDialog), and a sign-in here
      // replaces it.
      if (!isLive(session)) {
        return false;
      }

      return true;
    };

    useEffect(preloadWhenIdle, []);

    // A live session goes to /app: the one found on arrival, one signed in to
    // in another tab, or one found when the user comes back to this tab.
    useEffect(() => {
      const follow = () => {
        if (signedInHere.current) return;
        void loadUserInformation().then((isValid) => {
          if (isValid) router.replace('/app');
        });
      };
      const onVisible = () => {
        if (document.visibilityState === 'visible') follow();
      };

      follow();
      window.addEventListener('focus', follow);
      document.addEventListener('visibilitychange', onVisible);
      const off = onSessionChange((event) => {
        if (event.type === 'signed-in') follow();
      });

      return () => {
        window.removeEventListener('focus', follow);
        document.removeEventListener('visibilitychange', onVisible);
        off();
      };
      // Once per mount; the store is read when it is needed.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return (
      <AuthContext.Provider
        value={{
          setEmail,
          loginWithPasskey,
          beginOtpLogin,
          completeOtpLogin,
          hasProvenCode,
          signUpWithProvenCode,
          retryDeploy,
          handleExternalAuth,
          completeExternalAuth,
        }}
      >
        <WrappedComponent {...props} />
      </AuthContext.Provider>
    );
  };

  HOC.displayName = `withAuth(${WrappedComponent.displayName || WrappedComponent.name})`;

  return HOC;
};

export default withAuth;
