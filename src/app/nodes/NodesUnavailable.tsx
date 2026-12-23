import React, { type FC } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';

type Variant = 'section' | 'create' | 'error';

const COPY: Record<Variant, { title: string; description: string }> = {
  section: { title: 'unavailable.title', description: 'unavailable.description' },
  create: {
    title: 'unavailable.createTitle',
    description: 'unavailable.createDescription',
  },
  error: { title: 'errors.unavailable', description: 'errors.rateLimited' },
};

// section: the account has no nodes and may not deploy one. create: the deploy
// pages, for an account that may only manage the nodes it has. error: which of
// those holds couldn't be found out.
export const NodesUnavailable: FC<{ variant?: Variant }> = ({ variant = 'section' }) => {
  const t = useTranslations('nodes');
  const { title, description } = COPY[variant];
  return (
    <div className="flex w-full flex-col items-center justify-center gap-1.5 rounded-card bg-card p-10 text-center">
      <p className="text-card-title text-ink">{t(title)}</p>
      <p className="text-body-sm text-muted">{t(description)}</p>
      {variant === 'create' && (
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
