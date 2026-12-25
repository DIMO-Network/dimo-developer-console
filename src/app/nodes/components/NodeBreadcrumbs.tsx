'use client';

import React, { Fragment, type FC } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';

interface Props {
  // The pages below Nodes, outermost first; the last is the current one.
  trail: { label: string; href?: string }[];
}

export const NodeBreadcrumbs: FC<Props> = ({ trail }) => {
  const t = useTranslations('nodes');
  return (
    <nav className="mb-2 flex items-center gap-1.5 text-label text-muted">
      <Link href="/nodes" className="transition-colors hover:text-ink">
        {t('list.title')}
      </Link>
      {trail.map(({ label, href }) => (
        <Fragment key={label}>
          <span>/</span>
          {href ? (
            <Link href={href} className="transition-colors hover:text-ink">
              {label}
            </Link>
          ) : (
            <span className="text-ink">{label}</span>
          )}
        </Fragment>
      ))}
    </nav>
  );
};
