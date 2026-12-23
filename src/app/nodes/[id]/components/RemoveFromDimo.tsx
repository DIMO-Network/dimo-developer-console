'use client';

import React, { type FC } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ConfirmAction } from '@/app/nodes/components/ConfirmAction';
import { useNodeErrorText } from '@/app/nodes/components/nodeErrorText';
import { useRetireNode } from '@/hooks/useNodeActions';
import type { Node } from '@/types/node';

// The node's own zone, as its traffic record points into it: edge.<zone>.
const zoneOf = (node: Node): string =>
  node.records
    .find(({ purpose }) => purpose === 'traffic')
    ?.value.replace(/^[^.]+\./, '') ?? node.id;

/** Takes a node in the customer's own cloud off DIMO, leaving its servers there. */
export const RemoveFromDimo: FC<{ node: Node; label?: string }> = ({ node, label }) => {
  const t = useTranslations('nodes');
  const router = useRouter();
  const errorText = useNodeErrorText();
  const retire = useRetireNode(node.id);
  const names = { zone: zoneOf(node), hostname: node.hostname ?? node.id };
  return (
    <ConfirmAction
      label={label ?? t('retire.button')}
      variant="destructive-ghost"
      title={t('retire.title', { id: node.id })}
      subtitle={
        node.cloud === 'gcp'
          ? t('retire.warningGcp', names)
          : t('retire.warningAws', names)
      }
      onConfirm={async () => {
        await retire.mutateAsync();
        router.push('/nodes');
      }}
      errorText={(error) => errorText(error, 'retire')}
    />
  );
};
