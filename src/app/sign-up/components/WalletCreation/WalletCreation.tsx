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
import { AccountNotDeployedError, errorName } from '@/services/emailCodeErrors';
import { Button } from '@/components/Button';

interface IProps {
  auth?: Partial<IAuth>;
  onNext: (flow: string, auth?: Partial<IAuth>) => void;
}

enum WalletCreationType {
  CODE = 'code',
  PASSKEY = 'passkey',
  NO_PASSKEY = 'no-passkey',
  DEPLOY_FAILED = 'deploy-failed',
}

// The account exists but its wallet isn't deployed: nothing goes on until a
// retry deploys it.
const DeployFailed = ({ onRetry }: { onRetry: () => void }) => {
  const t = useTranslations('sign-up');
  return (
    <div className="sign-up__form">
      <div className="sign-up__header">
        <p className="text-title text-ink">{t('wallet.deployFailed.title')}</p>
      </div>
      <div className="otp-login-text">
        <p role="alert">{t('wallet.deployFailed.body')}</p>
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
}: {
  email: string;
  type: WalletCreationType | null;
  onCodeProven: () => void;
  signupComplete: (walletAddress: `0x${string}`) => void;
  onRetryDeploy: () => void;
}): ReactNode => {
  switch (type) {
    case WalletCreationType.DEPLOY_FAILED:
      return <DeployFailed onRetry={onRetryDeploy} />;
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

  // The account with the proven code (or, after a failed deploy, the deploy
  // alone), then the console account.
  const finishSignUp = async (email: string, passkey?: SignupPasskey) => {
    try {
      const result = await signUpWithProvenCode(passkey ? { passkey } : {});
      if (result.status !== 'signed-in') return giveUp();
      onNext('wallet-creation', { email, address: result.newWalletAddress });
    } catch (error: unknown) {
      if (error instanceof AccountNotDeployedError) {
        // Retryable: the account and its first session are kept.
        Sentry.captureMessage('Sign-up deploy failed', {
          extra: { error: error.reason },
        });
        setWalletCreationType(WalletCreationType.DEPLOY_FAILED);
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

  // The deploy again, with the account's first session: no second passkey.
  const retryDeploy = () => {
    setWalletCreationType(WalletCreationType.NO_PASSKEY);
    void finishSignUp(email);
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
      onRetryDeploy={retryDeploy}
    />
  );
};

export default WalletCreation;
