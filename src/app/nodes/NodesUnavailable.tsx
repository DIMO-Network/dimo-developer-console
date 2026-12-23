import React, { type FC } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';

// The section's notice, or with variant="create" the deploy pages' notice for
// an account that may only manage the nodes it has.
export const NodesUnavailable: FC<{ variant?: 'section' | 'create' }> = ({
  variant = 'section',
}) => {
  const t = useTranslations('nodes');
  const create = variant === 'create';
  return (
    <div className="flex w-full flex-col items-center justify-center gap-1.5 rounded-card bg-card p-10 text-center">
      <p className="text-card-title text-ink">
        {create ? t('unavailable.createTitle') : t('unavailable.title')}
      </p>
      <p className="text-body-sm text-muted">
        {create ? t('unavailable.createDescription') : t('unavailable.description')}
      </p>
      {create && (
        <Link
          href="/nodes"
          className="mt-3 text-body-sm text-ink underline underline-offset-2"
        >
          {t('unavailable.backToNodes')}
        </Link>
      )}
    </div>
  );
};
