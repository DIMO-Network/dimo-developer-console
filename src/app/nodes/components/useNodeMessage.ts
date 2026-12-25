import { useFormatter, useTranslations } from 'next-intl';
import { copyOf, type About, type Copy } from '@/utils/nodeMessages';
import { SUPPORT_EMAIL } from './docs';

/**
 * What node-control said about a node or a run, in the owner's language. Never
 * nothing for a message: one that isn't its own fixed text, such as an error of
 * AWS's, stays as it came (verbatim).
 */
export const useNodeMessage = () => {
  const t = useTranslations('nodes');
  const format = useFormatter();
  const words = ({ key, values, date, then }: Copy): string => {
    const day =
      date && format.dateTime(new Date(date), { dateStyle: 'long', timeZone: 'UTC' });
    const text = t(key, { email: SUPPORT_EMAIL, ...values, ...(day && { date: day }) });
    return then ? `${text} ${typeof then === 'string' ? then : words(then)}` : text;
  };
  return (
    message: string | undefined,
    about?: About,
  ): { text: string; verbatim: boolean } | null => {
    if (!message) return null;
    const copy = copyOf(message, about);
    return copy
      ? { text: words(copy), verbatim: false }
      : { text: message, verbatim: true };
  };
};
