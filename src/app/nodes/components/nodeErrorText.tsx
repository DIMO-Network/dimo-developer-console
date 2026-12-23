'use client';

import React, { type FC } from 'react';
import { useTranslations } from 'next-intl';
import { nodeErrorKey, refusalKey, type NodeAction } from '@/utils/nodeErrors';
import { asNodeError } from '@/utils/nodeRequest';
import { RUN_NODECTL_URL, SUPPORT_EMAIL } from './docs';

/** Words any failed node call; every screen's error text comes from here. */
export const useNodeErrorText = () => {
  const t = useTranslations('nodes');
  return (error: unknown, action?: NodeAction) =>
    t(nodeErrorKey(asNodeError(error), action), { email: SUPPORT_EMAIL });
};

/** Why the runner refused a job. */
export const RefusalText: FC<{ refusal: string; message?: string }> = ({
  refusal,
  message,
}) => {
  const t = useTranslations('nodes');
  return t.rich(refusalKey(refusal, message), {
    code: refusal,
    link: (chunks) => (
      <a
        href={RUN_NODECTL_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="text-ink underline underline-offset-2"
      >
        {chunks}
      </a>
    ),
  });
};
