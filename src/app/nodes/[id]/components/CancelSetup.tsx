'use client';

import React, { type FC } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ConfirmAction } from '@/app/nodes/components/ConfirmAction';
import { useNodeErrorText } from '@/app/nodes/components/nodeErrorText';
import { useRetireNode } from '@/hooks/useNodeActions';

export const CancelSetup: FC<{ id: string }> = ({ id }) => {
  const t = useTranslations('nodes');
  const router = useRouter();
  const errorText = useNodeErrorText();
  const retire = useRetireNode(id);
  return (
    <ConfirmAction
      label={t('connect.cancel.button')}
      title={t('connect.cancel.title', { id })}
      subtitle={t('connect.cancel.body')}
      confirmLabel={t('connect.cancel.button')}
      cancelLabel={t('connect.cancel.keep')}
      onConfirm={async () => {
        await retire.mutateAsync();
        router.push('/nodes');
      }}
      errorText={(error) => errorText(error, 'retire')}
    />
  );
};
