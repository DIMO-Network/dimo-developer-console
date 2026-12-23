'use client';

import React, { type FC } from 'react';
import { useTranslations } from 'next-intl';
import { ConfirmAction } from '@/app/nodes/components/ConfirmAction';
import { useNodeErrorText } from '@/app/nodes/components/nodeErrorText';
import { useRetireNode } from '@/hooks/useNodeActions';
import type { Node } from '@/types/node';

/**
 * Deletes a node on DIMO's cloud, by retiring it: DIMO keeps it up for the
 * export window and then removes it. Gone once that has started.
 */
export const ManagedDelete: FC<{ node: Node }> = ({ node }) => {
  const t = useTranslations('nodes');
  const errorText = useNodeErrorText();
  const retire = useRetireNode(node.id);
  if (node.mode !== 'managed' || node.exportUntil) return null;
  return (
    <ConfirmAction
      label={t('delete.button')}
      variant="destructive-ghost"
      title={t('delete.title', { id: node.id })}
      subtitle={t('delete.managed')}
      confirmLabel={t('delete.button')}
      onConfirm={() => retire.mutateAsync()}
      errorText={(error) => errorText(error, 'retire')}
    />
  );
};
