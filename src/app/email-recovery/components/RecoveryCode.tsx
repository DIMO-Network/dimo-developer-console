'use client';
import { FC, FormEvent, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { captureException } from '@sentry/nextjs';
import { Button } from '@/components/Button';
import { TextField } from '@/components/TextField';
import { TextError } from '@/components/TextError';
import {
  isReportableCodeError,
  useEmailCodeErrorMessage,
} from '@/hooks/useEmailCodeErrorMessage';
import { useResendCountdown } from '@/hooks/useResendCountdown';
import {
  AccountNeedsSupportError,
  NoAccountForEmailError,
} from '@/services/emailCodeErrors';
import { codeSignIn, forgetProvenCode, requestCode } from '@/services/emailCodeSession';
import { useRecoveryFlow } from './RecoveryFlowContext';

interface IProps {
  onNext: (flow: string) => void;
}

// Recovery emails a 6-digit code, where it used to email a link: the code opens
// a session on the account's own Turnkey user, which then replaces the passkeys
// (RewirePasskey).
export const RecoveryCode: FC<IProps> = ({ onNext }) => {
  const t = useTranslations('email-recovery');
  const tCommon = useTranslations('common');
  const { recovery, updateRecovery, restart } = useRecoveryFlow();
  const { email, codeHandle } = recovery;
  const [code, setCode] = useState('');
  // The message under the code, already translated.
  const [error, setError] = useState<string | null>(null);
  const codeErrorMessage = useEmailCodeErrorMessage();
  const [isChecking, setIsChecking] = useState(false);
  const [isResending, setIsResending] = useState(false);
  // The email form sent the code just before this step.
  const { secondsLeft, start } = useResendCountdown();
  useEffect(start, [start]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!email || !codeHandle || !code) return;
    setError(null);
    setIsChecking(true);
    try {
      const signedIn = await codeSignIn({ email, codeHandle, code });
      if (!signedIn) {
        setError(t('code.invalid'));
        return;
      }
      // The code's sign-in names the account's sub-organization: no lookup.
      updateRecovery({
        credential: signedIn.credential,
        subOrganizationId: signedIn.subOrganizationId,
      });
      onNext('enter-code');
    } catch (checkError) {
      // A right code for an email with no account: nothing to recover, and
      // recovery makes no account (its proven code is dropped).
      if (checkError instanceof NoAccountForEmailError) {
        forgetProvenCode(email);
        setError(t('rewire.noAccount'));
        return;
      }
      // A wrong code comes back as null: this is too many tries, or accounts or
      // Turnkey failing.
      if (isReportableCodeError(checkError)) captureException(checkError);
      // Developer support: no code can sign it in, so back to the email step,
      // with the message in a toast that outlives this step.
      if (checkError instanceof AccountNeedsSupportError) {
        toast.error(codeErrorMessage(checkError) ?? t('code.checkFailed'));
        restart();
        return;
      }
      setError(codeErrorMessage(checkError) ?? t('code.checkFailed'));
    } finally {
      setIsChecking(false);
    }
  };

  const handleResend = async () => {
    if (!email) return;
    setIsResending(true);
    try {
      updateRecovery({ codeHandle: await requestCode(email) });
      start();
      setCode('');
      setError(null);
      toast.success(t('code.resent'));
    } catch (sendError) {
      if (isReportableCodeError(sendError)) captureException(sendError);
      toast.error(codeErrorMessage(sendError) ?? t('code.resendFailed'));
    } finally {
      setIsResending(false);
    }
  };

  return (
    <div className="email-recovery__form">
      <div className="email-recovery__header">
        <p className="text-title text-ink">{t('code.title')}</p>
      </div>
      <form onSubmit={handleSubmit} className="email-recovery__input">
        <p className="text-body-sm text-muted">
          {t('code.sent', { email: email ?? '' })}
        </p>
        <label htmlFor="recovery-code" className="text-body-sm text-fg">
          {t('code.label')}
        </label>
        <TextField
          id="recovery-code"
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
        />
        {error && <TextError errorMessage={error} />}
        <Button
          variant="brand"
          type="submit"
          loading={isChecking}
          disabled={code.length !== 6 || isResending}
        >
          {tCommon('actions.continue')}
        </Button>
        <p className="text-body-sm text-muted">{t('code.hint')}</p>
        <Button
          type="button"
          variant="secondary"
          loading={isResending}
          disabled={isChecking || isResending || secondsLeft > 0}
          onClick={() => void handleResend()}
        >
          {secondsLeft > 0
            ? t('code.resendIn', { seconds: secondsLeft })
            : t('code.resend')}
        </Button>
      </form>
    </div>
  );
};

export default RecoveryCode;
