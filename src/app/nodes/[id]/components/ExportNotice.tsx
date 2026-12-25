'use client';

import React, { type FC } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { InformationCircleIcon } from '@heroicons/react/24/outline';

/** Until when a deleted node on DIMO's cloud still answers. */
export const ExportNotice: FC<{ exportUntil: string | null }> = ({ exportUntil }) => {
  const t = useTranslations('nodes');
  const format = useFormatter();
  // Past it, the node answers no more.
  if (!exportUntil || Date.parse(exportUntil) <= Date.now()) return null;
  return (
    <p className="flex items-start gap-3 rounded-card border border-warning/40 bg-warning/10 p-4 text-body-sm text-fg">
      <InformationCircleIcon
        aria-hidden="true"
        className="size-5 shrink-0 text-warning"
      />
      {t('progress.exportUntil', {
        date: format.dateTime(new Date(exportUntil), { dateStyle: 'long' }),
      })}
    </p>
  );
};
