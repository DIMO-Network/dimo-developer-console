'use client';

import { Anchor } from '@/components/Anchor';
import { Button } from '@/components/Button';
import { TextField } from '@/components/TextField';
import { useAuth } from '@/hooks/useAuth';
import { FC, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { captureException } from '@sentry/nextjs';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { explainSignUpRefusal } from '@/app/sign-up/signUpResult';
import {
  isReportableCodeError,
  useEmailCodeErrorMessage,
} from '@/hooks/useEmailCodeErrorMessage';
import { useResendCountdown } from '@/hooks/useResendCountdown';
import { useDeployRetry } from '@/hooks/useDeployRetry';
import { DeployFailed } from '@/components/DeployFailed';
import type { SignInResult } from '@/context/AuthContext';
import { AccountNeedsSupportError } from '@/services/emailCodeErrors';

interface IProps {
  currentEmail: string;
  // Back to the email form.
  backToStart: () => void;
}

// The emailed code, for every email: an existing account signs in, a new email
// goes on to sign up (with the proven code, kept in the browser), and a console
// account from before global accounts is told to contact support.
export const OtpInputForm: FC<IProps> = ({ currentEmail, backToStart }) => {
  const tSignIn = useTranslations('sign-in');
  const tSignUp = useTranslations('sign-up');
  const tCommon = useTranslations('common');
  const router = useRouter();
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isRequestingNewOtp, setIsRequestingNewOtp] = useState<boolean>(false);
  const [otp, setOtp] = useState<string[]>(Array(6).fill(''));
  const inputRefs = useRef<HTMLInputElement[]>([]);
  const { beginOtpLogin, completeOtpLogin } = useAuth();
  const [otpId, setOtpId] = useState<string>('');
  const codeErrorMessage = useEmailCodeErrorMessage();
  // accounts sends no second code within 30 s of the last (it answers a decoy).
  const { secondsLeft, start: startResendCountdown } = useResendCountdown();
  // A signed-in account whose wallet couldn't be deployed: a retry, nothing else.
  const { notDeployed, refused, retrying, caught, retry } = useDeployRetry();

  // A code that couldn't be sent: why, when accounts said, else `fallback`.
  const sendFailed = (error: unknown, fallback: string) => {
    if (isReportableCodeError(error)) captureException(error);
    toast.error(codeErrorMessage(error) ?? fallback);
  };

  // Ensure we have 6 references for 6 inputs
  useEffect(() => {
    if (inputRefs.current.length !== 6) {
      inputRefs.current = Array(6)
        .fill(null)
        .map(() => document.createElement('input'));
    }

    // Within 30 s of a code already sent to this email (this screen shown
    // again), that code's handle comes back and nothing is sent.
    beginOtpLogin()
      .then((id) => {
        setOtpId(id);
        startResendCountdown();
      })
      .catch((error) => sendFailed(error, tCommon('otp.sendFailed')));
  }, []);

  /**
   * Handle digit input
   */
  const handleChange = (value: string, index: number) => {
    // Only keep the last digit if user typed multiple
    const singleDigit = value.slice(-1).replace(/\D/, '');
    if (!singleDigit) return;

    const newOtp = [...otp];
    newOtp[index] = singleDigit;
    setOtp(newOtp);

    // Move focus to the next input if not on the last one
    if (index < 5 && singleDigit) {
      inputRefs.current[index + 1].focus();
    }
  };

  /**
   * Handle key events:
   * - If user presses backspace and the current input has a value, clear it.
   * - If user presses backspace and the current input is empty, move focus to the previous input (if any).
   */
  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>, index: number) => {
    if (event.key === 'Backspace') {
      event.preventDefault(); // Prevent the default backspace from navigating backward in some browsers

      // If there's a value in the current input, clear it
      if (otp[index]) {
        const newOtp = [...otp];
        newOtp[index] = '';
        setOtp(newOtp);
        // Optionally keep focus on the same input (so user can type a new digit)
        inputRefs.current[index]?.focus();
      }
      // Otherwise, move focus to the previous input (if any)
      else if (index > 0) {
        inputRefs.current[index - 1]?.focus();
      }
    }
  };

  /**
   * Combine the 6 digits into a single OTP string and verify
   */
  const goOn = (result: SignInResult) => {
    switch (result.status) {
      case 'signed-in':
        router.replace(result.newConsoleUser ? '/sign-up?flow=build-for' : '/app');
        return;
      case 'no-account':
        // The email only: the proven code stays in this browser's memory.
        router.push(`/sign-up?email=${encodeURIComponent(currentEmail)}`);
        return;
      case 'needs-support':
        toast.error(tSignIn('view.walletRestoreNeeded'));
        backToStart();
        return;
      default:
        toast.error(tCommon('otp.invalidCode'));
    }
  };

  const failed = (error: unknown) => {
    if (caught(error)) return;
    if (explainSignUpRefusal(error, () => router.replace('/sign-in'), tSignUp)) return;
    if (isReportableCodeError(error)) captureException(error);
    toast.error(codeErrorMessage(error) ?? tCommon('otp.loginFailed'));
    // Developer support, as for 'needs-support': no code can sign it in.
    if (error instanceof AccountNeedsSupportError) backToStart();
  };

  const handleVerify = async () => {
    const otpString = otp.join('');
    try {
      setIsLoading(true);
      goOn(await completeOtpLogin({ otp: otpString, otpId }));
    } catch (error) {
      failed(error);
    } finally {
      setIsLoading(false);
    }
  };

  const retryDeploy = async () => {
    try {
      const result = await retry();
      if (result) goOn(result);
    } catch (error) {
      failed(error);
    }
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();

    const pasteData = event.clipboardData.getData('text').replace(/\D/g, '');
    if (!pasteData) return;

    if (pasteData.length === 6) {
      const newOtp = pasteData.split('');
      setOtp(newOtp);
      // handleVerify();
    }
  };

  /**
   * Resend the OTP code
   */
  const handleResendCode = async () => {
    try {
      setIsRequestingNewOtp(true);
      const newOtpId = await beginOtpLogin();
      setOtpId(newOtpId);
      startResendCountdown();
      setOtp(Array(6).fill(''));
      toast.success(tCommon('otp.resent'));
    } catch (error) {
      sendFailed(error, tCommon('otp.resendFailed'));
    } finally {
      setIsRequestingNewOtp(false);
    }
  };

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
          <p className="text-title text-ink">{tCommon('otp.title')}</p>
        </div>
        <div className="otp-login-text">
          <p>
            {tCommon.rich('otp.enterCode', {
              email: currentEmail,
              strong: (chunks) => <strong>{chunks}</strong>,
            })}
          </p>
        </div>
        <div className="otp-inputs">
          {Array(6)
            .fill('')
            .map((_, i) => (
              <TextField
                key={i}
                className="otp-input"
                maxLength={1}
                type="text"
                ref={(el) => {
                  if (el) inputRefs.current[i] = el;
                }}
                readOnly={false}
                value={otp[i]}
                onChange={(e) => handleChange(e.target.value, i)}
                onKeyDown={(e) => handleKeyDown(e, i)}
                onPaste={(e) => handlePaste(e)}
              />
            ))}
        </div>
        <div className="flex w-full flex-col pt-4">
          <Button
            variant="brand"
            role="continue-button"
            onClick={handleVerify}
            disabled={otp.some((digit) => !digit)}
            loading={isLoading}
          >
            {tCommon('otp.signIn')}
          </Button>
          <Button
            variant="secondary"
            className="mt-3!"
            role="continue-button"
            onClick={handleResendCode}
            loading={isRequestingNewOtp}
            disabled={secondsLeft > 0}
          >
            {secondsLeft > 0
              ? tCommon('otp.resendIn', { seconds: secondsLeft })
              : tCommon('otp.resendCode')}
          </Button>
        </div>
        <div className="sign-in__extra-links">
          <div className="flex flex-row">
            <p className="terms-caption">
              {tCommon.rich('otp.troubleLoggingIn', {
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
