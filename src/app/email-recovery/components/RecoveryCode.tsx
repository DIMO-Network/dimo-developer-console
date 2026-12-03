'use client';
import { FC, FormEvent, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { captureException } from '@sentry/nextjs';
import { Button } from '@/components/Button';
import { TextField } from '@/components/TextField';
import { TextError } from '@/components/TextError';
import { credentialForCode, requestCode } from '@/services/emailCodeSession';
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
  const { recovery, updateRecovery } = useRecoveryFlow();
  const { email, codeHandle } = recovery;
  const [code, setCode] = useState('');
  const [error, setError] = useState<'invalid' | 'checkFailed' | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [isResending, setIsResending] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!email || !codeHandle || !code) return;
    setError(null);
    setIsChecking(true);
    try {
      const credential = await credentialForCode({ email, codeHandle, code });
      if (!credential) {
        setError('invalid');
        return;
      }
      updateRecovery({ credential });
      onNext('enter-code');
    } catch (checkError) {
      // A refusal comes back as null: this is accounts or Turnkey failing.
      captureException(checkError);
      setError('checkFailed');
    } finally {
      setIsChecking(false);
    }
  };

  const handleResend = async () => {
    if (!email) return;
    setIsResending(true);
    try {
      updateRecovery({ codeHandle: await requestCode(email) });
      setCode('');
      setError(null);
      toast.success(t('code.resent'));
    } catch (sendError) {
      captureException(sendError);
      toast.error(t('code.resendFailed'));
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
        {error === 'invalid' && <TextError errorMessage={t('code.invalid')} />}
        {error === 'checkFailed' && <TextError errorMessage={t('code.checkFailed')} />}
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
          disabled={isChecking || isResending}
          onClick={() => void handleResend()}
        >
          {t('code.resend')}
        </Button>
      </form>
    </div>
  );
};

export default RecoveryCode;
