import { useTranslations } from 'next-intl';
import type { Node } from '@/types/node';

/** "AWS account 441023871190": the account a node is bound to, or null before it is. */
export const useAccountName = (node: Node): string | null => {
  const t = useTranslations('nodes');
  if (node.aws?.accountId) {
    return t('detail.account.aws', { accountId: node.aws.accountId });
  }
  return node.gcp?.project
    ? t('detail.account.gcp', { project: node.gcp.project })
    : null;
};
