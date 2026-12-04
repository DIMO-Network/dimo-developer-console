'use client';

import { Anchor } from '@/components/Anchor';
import { BubbleLoader } from '@/components/BubbleLoader';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { FC, useEffect } from 'react';
import { captureException } from '@sentry/nextjs';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { explainSignUpRefusal } from '@/app/sign-up/signUpResult';
import {
  isReportableCodeError,
  useEmailCodeErrorMessage,
} from '@/hooks/useEmailCodeErrorMessage';
import { useDeployRetry } from '@/hooks/useDeployRetry';
import { DeployFailed } from '@/components/DeployFailed';
import type { SignInResult } from '@/context/AuthContext';

interface IProps {
  // Back to the email form.
  backToStart: () => void;
}

// Passkey sign-in with no email: the browser lists this site's passkeys, and
// Turnkey finds the chosen one's account. A console account made just now goes
// on to its onboarding.
export const PasskeyLogin: FC<IProps> = ({ backToStart }) => {
  const t = useTranslations('sign-in');
  const tSignUp = useTranslations('sign-up');
  const router = useRouter();
  const { loginWithPasskey } = useAuth();
  const codeErrorMessage = useEmailCodeErrorMessage();

  // A signed-in account whose wallet couldn't be deployed: a retry, nothing else.
  const { notDeployed, refused, retrying, caught, retry } = useDeployRetry();

  const goOn = (result: SignInResult) => {
    if (result.status === 'unknown-passkey') {
      toast.error(t('passkey.unknownPasskey'));
      backToStart();
      return;
    }
    if (result.status !== 'signed-in') {
      toast.error(t('passkey.loginFailed'));
      backToStart();
      return;
    }
    router.replace(result.newConsoleUser ? '/sign-up?flow=build-for' : '/app');
  };

  const failed = (error: unknown) => {
    if (caught(error)) return;
    backToStart();
    if (explainSignUpRefusal(error, () => router.replace('/sign-in'), tSignUp)) return;
    // NotAllowedError: the person closed the prompt, or it timed out.
    if (error instanceof Error && error.name === 'NotAllowedError') return;
    // Too many requests, or an outage, on the account lookup after the prompt.
    if (isReportableCodeError(error)) captureException(error);
    toast.error(codeErrorMessage(error) ?? t('passkey.loginFailed'));
  };

  const handleLoginWithPasskey = async () => {
    try {
      goOn(await loginWithPasskey());
    } catch (error: unknown) {
      failed(error);
    }
  };

  const retryDeploy = async () => {
    try {
      const result = await retry();
      if (result) goOn(result);
    } catch (error: unknown) {
      failed(error);
    }
  };

  useEffect(() => {
    void handleLoginWithPasskey();
  }, []);
  if (notDeployed) {
    return (
      <DeployFailed
        page="sign-in"
        onRetry={() => void retryDeploy()}
        busy={retrying}
        refused={refused}
      />
    );
  }

  return (
    <>
      <div className="sign-in__form">
        <div className="sign-in__header">
          <p className="text-title text-ink">{t('passkey.title')}</p>
        </div>
        <BubbleLoader isLoading={true} />
        <div className="sign-in__extra-links">
          <div className="flex flex-row">
            <p className="terms-caption">
              {/* Rarely used: not worth a prefetch while sign-in loads. */}
              {t.rich('passkey.lostPasskey', {
                recover: (chunks) => (
                  <Anchor
                    href="/email-recovery"
                    prefetch={false}
                    target="_self"
                    className="grey underline"
                  >
                    {chunks}
                  </Anchor>
                ),
              })}
            </p>
          </div>
          <div className="flex flex-row">
            <p className="terms-caption">
              {t.rich('passkey.troubleLoggingIn', {
                support: (chunks) => (
                  <Anchor
                    href="mailto:developer-support@dimo.org"
                    className="grey underline"
                  >
                    {chunks}
                  </Anchor>
                ),
              })}
            </p>
          </div>
        </div>
      </div>
    </>
  );
};
