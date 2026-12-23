'use client';

import React, { type FC, type PropsWithChildren, type ReactNode } from 'react';
import classNames from 'classnames';
import { useTranslations } from 'next-intl';
import { ArrowTopRightOnSquareIcon } from '@heroicons/react/24/outline';
import '@/components/Button/Button.css';
import { WarningAmberIcon } from '@/components/Icons';
import { StepTracker } from '@/components/StepTracker';
import { NodeBreadcrumbs } from './NodeBreadcrumbs';

// The section card of the license details page.
export const NodeSection: FC<
  PropsWithChildren<{ title: ReactNode; actions?: ReactNode; id?: string }>
> = ({ title, actions, id, children }) => (
  <section id={id} className="flex min-w-0 flex-col gap-4 rounded-card bg-card p-4">
    <div className="flex min-h-10 flex-wrap items-center justify-between gap-2">
      <h2 className="min-w-0 break-words text-card-title text-ink">{title}</h2>
      {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
    </div>
    {children}
  </section>
);

// Something the owner has to know or do, above what it is about.
export const Notice: FC<
  PropsWithChildren<{ title: ReactNode; tone?: 'warning' | 'negative' }>
> = ({ title, tone = 'warning', children }) => (
  <div
    className={classNames(
      'flex min-w-0 flex-row gap-3 rounded-card p-4',
      tone === 'warning' ? 'border border-warning/40 bg-warning/10' : 'bg-negative-soft',
    )}
  >
    {tone === 'warning' && (
      <WarningAmberIcon className="mt-0.5 size-5 shrink-0 text-warning" />
    )}
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <h2
        className={classNames(
          'break-words text-card-title',
          tone === 'warning' ? 'text-fg' : 'text-negative',
        )}
      >
        {title}
      </h2>
      {children}
    </div>
  </div>
);

export const Body: FC<PropsWithChildren> = ({ children }) => (
  <p className="break-words text-body-sm text-muted">{children}</p>
);

export const Hint: FC<PropsWithChildren> = ({ children }) => (
  <p className="break-words text-label font-normal text-muted">{children}</p>
);

export const ErrorLine: FC<PropsWithChildren> = ({ children }) => (
  <p role="alert" className="text-body-sm text-negative">
    {children}
  </p>
);

/** Opens another site in a new tab, as a button. Disabled when the link isn't one we trust. */
export const ExternalButton: FC<
  PropsWithChildren<{ href: string | null; variant?: 'primary' | 'secondary' }>
> = ({ href, variant = 'secondary', children }) => {
  const content = (
    <>
      {children}
      <ArrowTopRightOnSquareIcon aria-hidden="true" className="size-4 shrink-0" />
    </>
  );
  return href ? (
    <a
      className={classNames('button', variant, 'w-fit')}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
    >
      {content}
    </a>
  ) : (
    <button type="button" disabled className={classNames('button', variant, 'w-fit')}>
      {content}
    </button>
  );
};

/** A link inside or after a sentence, opening another site in a new tab. */
export const ExternalLink: FC<PropsWithChildren<{ href: string }>> = ({
  href,
  children,
}) => (
  <a
    href={href}
    target="_blank"
    rel="noopener noreferrer"
    className="text-ink underline underline-offset-2"
  >
    {children}
  </a>
);

/** One page of the way to a new node: the form on the left, the steps on the right. */
export const WizardLayout: FC<
  PropsWithChildren<{
    trail: { label: string; href?: string }[];
    title: string;
    intro?: ReactNode;
    // Message keys: MANAGED_STEPS or BYO_STEPS.
    steps: string[];
    current: number;
  }>
> = ({ trail, title, intro, steps, current, children }) => {
  const t = useTranslations('nodes');
  return (
    <>
      <NodeBreadcrumbs trail={trail} />
      <div className="flex flex-col-reverse gap-6 lg:flex-row lg:items-start">
        <div className="flex min-w-0 max-w-[840px] flex-1 flex-col gap-4">
          <div className="flex flex-col gap-2">
            <h2 className="text-title text-ink">{title}</h2>
            {intro && <Body>{intro}</Body>}
          </div>
          {children}
        </div>
        <div className="w-full lg:ml-auto lg:w-[280px] lg:shrink-0">
          <StepTracker steps={steps.map((key) => t(key))} current={current} />
        </div>
      </div>
    </>
  );
};

/** What node-control or the run said, as it said it: never translated. */
export const Verbatim: FC<{ text: string }> = ({ text }) => (
  <p className="whitespace-pre-wrap break-normal wrap-anywhere rounded-control bg-control px-3 py-2 font-mono text-code text-fg">
    {text}
  </p>
);
