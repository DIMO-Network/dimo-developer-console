'use client';

import React, { type FC } from 'react';
import { useFormatter, useTranslations } from 'next-intl';

// Above a page that keeps showing what it last loaded.
export const StaleNote: FC<{ at: number }> = ({ at }) => {
  const t = useTranslations('nodes');
  const format = useFormatter();
  return (
    <p role="status" className="text-label text-muted">
      {t('errors.stale', {
        time: format.dateTime(at, { hour: '2-digit', minute: '2-digit' }),
      })}
    </p>
  );
};
