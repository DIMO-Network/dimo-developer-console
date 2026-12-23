import { useFormatter, useTranslations } from 'next-intl';
import { MSG_UPDATE } from '@/utils/nodeLinks';

// node-control's fixed messages about a node, by how each starts, with the copy
// that says the same in the owner's language. null: the page already says it.
const KNOWN: [start: string, key: string | null][] = [
  [MSG_UPDATE, null],
  ['runner paused by the account owner', 'paused.title'],
  ['waiting for AWS capacity', 'stateMessage.capacity'],
  ['AWS has not raised this account', 'stateMessage.capacityGivenUp'],
  ['AWS is not letting this account run CodeBuild builds', 'stateMessage.noBuilds'],
  ["DIMO could not create this node's AWS account", 'stateMessage.noAccount'],
];
const CLOSING_RE = /^AWS allows closing this account on (\d{4}-\d{2}-\d{2})/;

/**
 * A node's stateMessage in the owner's language. One this build doesn't know,
 * such as an error of AWS's, stays as node-control wrote it (verbatim).
 */
export const useStateMessage = () => {
  const t = useTranslations('nodes');
  const format = useFormatter();
  return (message: string | undefined): { text: string; verbatim: boolean } | null => {
    if (!message) return null;
    const closing = CLOSING_RE.exec(message)?.[1];
    if (closing) {
      const date = format.dateTime(new Date(closing), {
        dateStyle: 'long',
        timeZone: 'UTC',
      });
      return { text: t('stateMessage.closing', { date }), verbatim: false };
    }
    const known = KNOWN.find(([start]) => message.startsWith(start));
    if (!known) return { text: message, verbatim: true };
    return known[1] === null ? null : { text: t(known[1]), verbatim: false };
  };
};
