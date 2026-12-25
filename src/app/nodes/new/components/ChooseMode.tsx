'use client';

import React, { useState, type FC, type KeyboardEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import classNames from 'classnames';
import { CloudIcon, GlobeAltIcon } from '@heroicons/react/24/outline';
import { BYO_STEPS, MANAGED_STEPS } from '@/app/nodes/components/steps';
import { WizardLayout } from '@/app/nodes/components/ui';
import { Button } from '@/components/Button';
import type { NodeMode } from '@/types/node';
import { NODES_MANAGED_ENABLED } from '@/utils/featureFlags';

const ModeCard: FC<{
  title: string;
  body: string;
  note?: string;
  icon: ReactNode;
  selected: boolean;
  disabled?: boolean;
  // Tab stops at one card of the group.
  tabStop: boolean;
  onSelect: () => void;
}> = ({ title, body, note, icon, selected, disabled, tabStop, onSelect }) => (
  <button
    type="button"
    role="radio"
    aria-checked={selected}
    tabIndex={tabStop ? 0 : -1}
    disabled={disabled}
    onClick={onSelect}
    className={classNames(
      'flex w-full flex-row items-center justify-between gap-4 rounded-card p-4 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-40',
      selected
        ? 'bg-control text-ink shadow-selected'
        : 'bg-card text-ink enabled:hover:bg-control/70',
    )}
  >
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className="text-card-title">{title}</span>
      <span className="text-body-sm text-muted">{body}</span>
      {note && <span className="text-label text-muted">{note}</span>}
    </span>
    {icon}
  </button>
);

const STEPS: Record<string, number> = {
  ArrowDown: 1,
  ArrowRight: 1,
  ArrowUp: -1,
  ArrowLeft: -1,
};

/** Moves to the next card that isn't off, and chooses it, as radio buttons do. */
const onArrow = (event: KeyboardEvent<HTMLElement>) => {
  const step = STEPS[event.key];
  // With one of these it is the browser's: Alt+Left goes back.
  if (!step || event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  const cards = [
    ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
      '[role="radio"]:not(:disabled)',
    ),
  ];
  const at = cards.findIndex((card) => card === document.activeElement);
  const next = cards.at((at + step) % cards.length);
  next?.focus();
  next?.click();
};

export const ChooseMode: FC = () => {
  const t = useTranslations('nodes');
  const tCommon = useTranslations('common');
  const router = useRouter();
  const [mode, setMode] = useState<NodeMode | null>(null);
  const tabStop = mode ?? (NODES_MANAGED_ENABLED ? 'managed' : 'byo');

  return (
    <WizardLayout
      trail={[{ label: t('wizard.newNode') }]}
      title={t('choose.title')}
      intro={t('choose.intro')}
      steps={mode === 'managed' ? MANAGED_STEPS : BYO_STEPS}
      current={0}
    >
      <div
        role="radiogroup"
        aria-label={t('choose.title')}
        onKeyDown={onArrow}
        className="flex flex-col gap-3"
      >
        <ModeCard
          title={t('choose.managed.title')}
          body={t('choose.managed.body')}
          note={NODES_MANAGED_ENABLED ? undefined : t('choose.managedLater')}
          icon={<CloudIcon aria-hidden="true" className="size-5 shrink-0" />}
          selected={mode === 'managed'}
          disabled={!NODES_MANAGED_ENABLED}
          tabStop={tabStop === 'managed'}
          onSelect={() => setMode('managed')}
        />
        <ModeCard
          title={t('choose.byo.title')}
          body={t('choose.byo.body')}
          icon={<GlobeAltIcon aria-hidden="true" className="size-5 shrink-0" />}
          selected={mode === 'byo'}
          tabStop={tabStop === 'byo'}
          onSelect={() => setMode('byo')}
        />
      </div>
      <div className="mt-4 grid grid-cols-2 gap-4">
        <Button variant="secondary" onClick={() => router.push('/nodes')}>
          {tCommon('actions.cancel')}
        </Button>
        <Button disabled={!mode} onClick={() => router.push(`/nodes/new/${mode}`)}>
          {tCommon('actions.next')}
        </Button>
      </div>
    </WizardLayout>
  );
};
