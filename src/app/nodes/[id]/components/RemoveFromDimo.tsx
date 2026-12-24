'use client';

import React, { type FC } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ConfirmAction } from '@/app/nodes/components/ConfirmAction';
import { useNodeErrorText } from '@/app/nodes/components/nodeErrorText';
import { useRetireNode } from '@/hooks/useNodeActions';
import type { Node } from '@/types/node';
import { neverDeployed } from '@/utils/nodeLinks';

/** Takes a node in the customer's own cloud off DIMO, leaving its servers there. */
export const RemoveFromDimo: FC<{
  node: Node;
  label?: string;
  // "Delete node", which the warning names otherwise, can't work here.
  byHand?: boolean;
}> = ({ node, label, byHand = false }) => {
  const t = useTranslations('nodes');
  const router = useRouter();
  const errorText = useNodeErrorText();
  const retire = useRetireNode(node.id);
  const hostname = node.hostname ?? node.id;
  return (
    <ConfirmAction
      label={label ?? t('retire.button')}
      variant="destructive-ghost"
      title={t('retire.title', { id: node.id })}
      subtitle={
        byHand
          ? t('retire.warningByHand', { hostname })
          : neverDeployed(node)
            ? t('retire.warningUnfinished')
            : node.cloud === 'gcp'
              ? t('retire.warningGcp', { hostname })
              : t('retire.warningAws', { hostname })
      }
      confirmLabel={t('retire.button')}
      onConfirm={async () => {
        await retire.mutateAsync();
        router.push('/nodes');
      }}
      errorText={(error) => errorText(error, 'retire')}
    />
  );
};
