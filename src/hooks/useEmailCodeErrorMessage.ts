'use client';
import { useTranslations } from 'next-intl';
import {
  EmailCodeUnavailableError,
  minutesToWait,
  TooManyCodeTriesError,
} from '@/services/emailCodeErrors';

// The message for an emailed code that couldn't be sent or checked for a
// reason other than the code itself: too many tries (with the wait, when
// accounts gave one), or the code routes unavailable. null for anything else.
export const useEmailCodeErrorMessage = () => {
  const tCommon = useTranslations('common');
  return (error: unknown): string | null => {
    if (error instanceof TooManyCodeTriesError) {
      const minutes = minutesToWait(error);
      return minutes
        ? tCommon('otp.tooManyTriesFor', { minutes })
        : tCommon('otp.tooManyTries');
    }
    if (error instanceof EmailCodeUnavailableError) return tCommon('otp.unavailable');
    return null;
  };
};

// Too many tries is accounts answering as designed: nothing to report.
export const isReportableCodeError = (error: unknown): boolean =>
  !(error instanceof TooManyCodeTriesError);
