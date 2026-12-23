'use client';

import React, { useState, type FC, type ReactNode } from 'react';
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
  onSelect: () => void;
}> = ({ title, body, note, icon, selected, disabled, onSelect }) => (
  <button
    type="button"
    role="radio"
    aria-checked={selected}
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

export const ChooseMode: FC = () => {
  const t = useTranslations('nodes');
  const tCommon = useTranslations('common');
  const router = useRouter();
  const [mode, setMode] = useState<NodeMode | null>(null);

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
        className="flex flex-col gap-3"
      >
        <ModeCard
          title={t('choose.managed.title')}
          body={t('choose.managed.body')}
          note={NODES_MANAGED_ENABLED ? undefined : t('choose.managedLater')}
          icon={<CloudIcon aria-hidden="true" className="size-5 shrink-0" />}
          selected={mode === 'managed'}
          disabled={!NODES_MANAGED_ENABLED}
          onSelect={() => setMode('managed')}
        />
        <ModeCard
          title={t('choose.byo.title')}
          body={t('choose.byo.body')}
          icon={<GlobeAltIcon aria-hidden="true" className="size-5 shrink-0" />}
          selected={mode === 'byo'}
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
