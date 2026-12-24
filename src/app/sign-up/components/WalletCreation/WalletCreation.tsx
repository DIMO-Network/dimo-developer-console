'use client';
import { IAuth } from '@/types/auth';
import { FC, ReactNode, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useMixPanel } from '@/hooks/useMixPanel';
import { usePasskey } from '@/hooks/usePasskey';
import { toast } from 'sonner';
import * as Sentry from '@sentry/nextjs';
import type { SignupPasskey } from '@dimo-network/transactions/accounts';

import { PasskeySignup } from '@/app/sign-up/components/WalletCreation/PasskeySignup';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { OtpSignup } from './OtpSignup';
import { isNull } from 'lodash';
import { NoPasskeySignup } from './NoPasskeyAccount';
import { explainSignUpRefusal } from '@/app/sign-up/signUpResult';
import {
  EmailCodeUnavailableError,
  errorName,
  SignUpConflictError,
  TooManyCodeTriesError,
} from '@/services/emailCodeErrors';
import { useEmailCodeErrorMessage } from '@/hooks/useEmailCodeErrorMessage';
import { Button } from '@/components/Button';
import { DeployFailed } from '@/components/DeployFailed';
import { useDeployRetry } from '@/hooks/useDeployRetry';
import type { SignInResult } from '@/context/AuthContext';

interface IProps {
  auth?: Partial<IAuth>;
  onNext: (flow: string, auth?: Partial<IAuth>) => void;
}

enum WalletCreationType {
  CODE = 'code',
  PASSKEY = 'passkey',
  NO_PASSKEY = 'no-passkey',
  DEPLOY_FAILED = 'deploy-failed',
  SIGN_UP_RETRY = 'sign-up-retry',
}

// accounts didn't take the sign-up (too many requests, or an outage) and the
// email's proven code is still good: the same screen tries again.
const SignUpRetry: FC<{ message: string; onRetry: () => void }> = ({
  message,
  onRetry,
}) => {
  const t = useTranslations('sign-up');
  return (
    <div className="sign-up__form">
      <div className="otp-login-text">
        <p role="alert">{message}</p>
      </div>
      <Button variant="brand" type="button" onClick={onRetry}>
        {t('wallet.deployFailed.tryAgain')}
      </Button>
    </div>
  );
};

const WalletCreationForm = ({
  email,
  type,
  onCodeProven,
  signupComplete,
  onRetryDeploy,
  deployRefused,
  retryMessage,
  onRetrySignUp,
}: {
  email: string;
  type: WalletCreationType | null;
  onCodeProven: () => void;
  signupComplete: (walletAddress: `0x${string}`) => void;
  onRetryDeploy: () => void;
  deployRefused: boolean;
  retryMessage: string;
  onRetrySignUp: () => void;
}): ReactNode => {
  switch (type) {
    case WalletCreationType.SIGN_UP_RETRY:
      return <SignUpRetry message={retryMessage} onRetry={onRetrySignUp} />;
    case WalletCreationType.DEPLOY_FAILED:
      return (
        <DeployFailed page="sign-up" onRetry={onRetryDeploy} refused={deployRefused} />
      );
    case WalletCreationType.CODE:
      return (
        <OtpSignup
          email={email}
          onCodeProven={onCodeProven}
          handleSignupComplete={signupComplete}
        />
      );
    case WalletCreationType.NO_PASSKEY:
      return <NoPasskeySignup />;
    case WalletCreationType.PASSKEY:
      return <PasskeySignup />;
    default:
      return null;
  }
};

// Sign-up on accounts v2: the emailed code first (already proven when the
// person came from the sign-in page's code screen), then a passkey where the
// browser can make one, then the account with that code (POST
// /api/v2/accounts) and the console account. An email that turns out to have
// an account signs in instead.
export const WalletCreation: FC<IProps> = ({ onNext }) => {
  const t = useTranslations('sign-up');
  const router = useRouter();
  const searchParams = useSearchParams();
  const { trackEvent } = useMixPanel();
  const [email, setEmailState] = useState<string>('');
  const [walletCreationType, setWalletCreationType] = useState<WalletCreationType | null>(
    null,
  );
  const { setEmail, hasProvenCode, signUpWithProvenCode } = useAuth();
  const codeErrorMessage = useEmailCodeErrorMessage();
  const [retryMessage, setRetryMessage] = useState('');
  // The passkey made for this sign-up, kept for a retry: no second prompt.
  const passkeyMade = useRef<SignupPasskey | undefined>(undefined);
  // Once: a second run would ask for a second passkey and a second account.
  const creating = useRef(false);

  const { isPasskeyAvailable, getNewUserPasskey } = usePasskey();

  // This screen is a spinner: a failure has to leave it. Sign-in picks up an
  // account that got as far as accounts.
  const giveUp = () => {
    toast.error(t('wallet.createFailed'));
    router.replace('/sign-in');
  };

  const tryCreatePasskey = async (email: string): Promise<SignupPasskey | undefined> => {
    if (!isPasskeyAvailable) return undefined;
    try {
      const { encodedChallenge, attestation } = await getNewUserPasskey(email);
      return { challenge: encodedChallenge, attestation };
    } catch (error) {
      // NotAllowedError: the person closed the prompt. The account goes on
      // without a passkey; it signs in with emailed codes.
      console.error('No passkey for the new account:', errorName(error));
      return undefined;
    }
  };

  const signupComplete = (walletAddress: `0x${string}`) => {
    onNext('wallet-creation', {
      email: email,
      address: walletAddress,
    });
  };

  // A wallet that couldn't be deployed: nothing goes on until a retry.
  const { caught, retry, refused: deployRefused } = useDeployRetry();

  const goOn = (email: string, result: SignInResult) => {
    if (result.status !== 'signed-in') return giveUp();
    onNext('wallet-creation', { email, address: result.newWalletAddress });
  };

  const failed = (error: unknown) => {
    if (error instanceof SignUpConflictError) {
      if (error.again) {
        // Proven with no account and refused as existing, twice: support.
        Sentry.captureMessage('Sign-up failed', { extra: { error: errorName(error) } });
        toast.error(t('wallet.needsSupport'));
        router.replace('/sign-in');
        return;
      }
      // The account exists after all (the proof is forgotten): a fresh code
      // signs in to it.
      toast.info(t('wallet.accountExists'));
      creating.current = false;
      setWalletCreationType(WalletCreationType.CODE);
      return;
    }
    if (caught(error)) {
      // Retryable: the account and its first session are kept (AuthProvider).
      setWalletCreationType(WalletCreationType.DEPLOY_FAILED);
      return;
    }
    // 429 and 5xx: accounts didn't take the proof, which is kept; the same
    // screen offers a retry (see signUpWithProvenCode).
    const status = (error as { status?: unknown })?.status;
    if (
      error instanceof TooManyCodeTriesError ||
      error instanceof EmailCodeUnavailableError ||
      (typeof status === 'number' && status >= 500)
    ) {
      if (!(error instanceof TooManyCodeTriesError)) {
        Sentry.captureMessage('Sign-up failed', { extra: { error: errorName(error) } });
      }
      setRetryMessage(codeErrorMessage(error) ?? t('wallet.createFailed'));
      setWalletCreationType(WalletCreationType.SIGN_UP_RETRY);
      return;
    }
    if (explainSignUpRefusal(error, () => router.replace('/sign-in'), t)) {
      // Told why; still leave the spinner.
      router.replace('/sign-in');
      return;
    }
    // By name only: this step held the email code's proof.
    Sentry.captureMessage('Sign-up failed', { extra: { error: errorName(error) } });
    giveUp();
  };

  // The account with the proven code, deployed, then the console account.
  const finishSignUp = async (email: string, passkey?: SignupPasskey) => {
    passkeyMade.current = passkey;
    try {
      goOn(email, await signUpWithProvenCode(passkey ? { passkey } : {}));
    } catch (error: unknown) {
      failed(error);
    }
  };

  const createAccount = async (email: string) => {
    if (creating.current) return;
    creating.current = true;
    // The passkey screen while the browser's prompt is open.
    if (isPasskeyAvailable) setWalletCreationType(WalletCreationType.PASSKEY);
    const passkey = await tryCreatePasskey(email);
    setWalletCreationType(
      passkey ? WalletCreationType.PASSKEY : WalletCreationType.NO_PASSKEY,
    );
    trackEvent('Account Creation', {
      distinct_id: email,
      withPasskey: !!passkey,
    });
    await finishSignUp(email, passkey);
  };

  const retrySignUp = async () => {
    setWalletCreationType(
      passkeyMade.current ? WalletCreationType.PASSKEY : WalletCreationType.NO_PASSKEY,
    );
    await finishSignUp(email, passkeyMade.current);
  };

  // The deploy again, with the account's first session: no second passkey.
  const retryDeploy = async () => {
    setWalletCreationType(WalletCreationType.NO_PASSKEY);
    try {
      const result = await retry();
      if (result) goOn(email, result);
      else setWalletCreationType(WalletCreationType.DEPLOY_FAILED);
    } catch (error: unknown) {
      failed(error);
    }
  };

  useEffect(() => {
    if (isNull(isPasskeyAvailable)) return;
    const email = searchParams.get('email');
    if (!email) {
      router.replace('/sign-in');
      return;
    }
    setEmailState(email);
    setEmail(email);
    void hasProvenCode().then((proven) => {
      if (proven) void createAccount(email);
      else setWalletCreationType(WalletCreationType.CODE);
    });
  }, [searchParams, isPasskeyAvailable]);

  return (
    <WalletCreationForm
      email={email}
      type={walletCreationType}
      onCodeProven={() => void createAccount(email)}
      signupComplete={signupComplete}
      onRetryDeploy={() => void retryDeploy()}
      deployRefused={deployRefused}
      retryMessage={retryMessage}
      onRetrySignUp={() => void retrySignUp()}
    />
  );
};

export default WalletCreation;
