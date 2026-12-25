'use client';

import React, { useState, type FC } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Field } from '@/app/nodes/components/Field';
import { useNodeErrorText } from '@/app/nodes/components/nodeErrorText';
import { Body, ErrorLine, Hint, NodeSection } from '@/app/nodes/components/ui';
import { Button } from '@/components/Button';
import { NativeSelect } from '@/components/NativeSelect';
import { SegmentedControl } from '@/components/SegmentedControl';
import { useNodeJob, useUpdateNode } from '@/hooks/useNodeActions';
import type { MaintenanceWindow, Node } from '@/types/node';
import { runnerPaused } from '@/utils/nodeLinks';
import { OFFLINE, type NodeActionError } from '@/utils/nodeRequest';
import { newerRelease } from './Overview';

/** busy: a run is going on, and node-control takes no other job. */
export const Updates: FC<{ node: Node; busy: boolean }> = ({ node, busy }) => {
  const t = useTranslations('nodes');
  return (
    <NodeSection title={t('updates.title')}>
      <Channel node={node} />
      <Window node={node} />
      <ApplySettings node={node} busy={busy} />
    </NodeSection>
  );
};

/** Why a setting wasn't saved, where there is more to say than that. */
const useSaveError = () => {
  const t = useTranslations('nodes');
  const errorText = useNodeErrorText();
  return (error: NodeActionError) =>
    error.status === 429 || error.code === OFFLINE
      ? errorText(error, 'update')
      : t('errors.save');
};

const Channel: FC<{ node: Node }> = ({ node }) => {
  const t = useTranslations('nodes');
  const saveError = useSaveError();
  const update = useUpdateNode(node.id);
  const settable = node.channel === 'regular' || node.channel === 'slow';
  return (
    <div role="group" aria-label={t('updates.channel')} className="flex flex-col gap-2">
      <span className="text-label text-fg">{t('updates.channel')}</span>
      {settable ? (
        <>
          <SegmentedControl
            // The choice shows while it is being saved.
            value={(update.isPending && update.variables.channel) || node.channel}
            onChange={(channel) => {
              if (channel === node.channel || update.isPending) return;
              update.mutate(
                { channel: channel as 'regular' | 'slow' },
                {
                  onSuccess: () => toast.success(t('updates.saved')),
                  onError: (error) => toast.error(saveError(error)),
                },
              );
            }}
            options={(['regular', 'slow'] as const).map((value) => ({
              value,
              label: t(`channel.${value}`),
            }))}
          />
          <Hint>{t('channel.help')}</Hint>
        </>
      ) : (
        <span className="w-fit rounded-chip bg-highest px-2 py-0.5 text-label text-muted">
          {node.channel === 'internal' ? t('channel.internal') : node.channel}
        </span>
      )}
    </div>
  );
};

// DIMO's default, which a node without a window of its own gets.
const DEFAULT_WINDOW: MaintenanceWindow = {
  weekday: null,
  startHourUTC: 2,
  durationHours: 4,
};
const DAILY = 'daily';
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);
// 1 January 2023 was a Sunday, weekday 0.
const dayOf = (weekday: number) => new Date(Date.UTC(2023, 0, 1 + weekday));

const Window: FC<{ node: Node }> = ({ node }) => {
  const t = useTranslations('nodes');
  const saveError = useSaveError();
  const tCommon = useTranslations('common');
  const format = useFormatter();
  const update = useUpdateNode(node.id);
  // Only what the owner changed: a refresh of the node never overwrites it.
  const [draft, setDraft] = useState<MaintenanceWindow | null>(null);
  const window = draft ?? node.maintenanceWindow ?? DEFAULT_WINDOW;
  const change = (part: Partial<MaintenanceWindow>) => setDraft({ ...window, ...part });

  return (
    <div role="group" aria-label={t('updates.window')} className="flex flex-col gap-2">
      <span className="text-label text-fg">{t('updates.window')}</span>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Field label={t('maintenance.day')}>
          <NativeSelect
            value={window.weekday ?? DAILY}
            onChange={({ target }) =>
              change({
                weekday:
                  target.value === DAILY
                    ? null
                    : (Number(target.value) as MaintenanceWindow['weekday']),
              })
            }
          >
            <option value={DAILY}>{t('maintenance.daily')}</option>
            {range(0, 6).map((weekday) => (
              <option key={weekday} value={weekday}>
                {format.dateTime(dayOf(weekday), { weekday: 'long', timeZone: 'UTC' })}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label={t('maintenance.start')}>
          <NativeSelect
            value={window.startHourUTC}
            onChange={({ target }) => change({ startHourUTC: Number(target.value) })}
          >
            {range(0, 23).map((hour) => (
              <option key={hour} value={hour}>
                {`${String(hour).padStart(2, '0')}:00 UTC`}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label={t('maintenance.length')}>
          <NativeSelect
            value={window.durationHours}
            onChange={({ target }) => change({ durationHours: Number(target.value) })}
          >
            {range(1, 8).map((count) => (
              <option key={count} value={count}>
                {t('maintenance.hours', { count })}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Button
          variant="secondary"
          className="w-fit"
          aria-label={t('maintenance.save')}
          loading={update.isPending}
          disabled={!draft}
          onClick={() =>
            update.mutate(
              { maintenanceWindow: window },
              {
                onSuccess: () => {
                  setDraft(null);
                  toast.success(t('updates.saved'));
                },
                onError: (error) => toast.error(saveError(error)),
              },
            )
          }
        >
          {tCommon('actions.save')}
        </Button>
      </div>
      <Hint>{t('maintenance.help')}</Hint>
    </div>
  );
};

/** Runs the release the node already has again, to take a changed setting in. */
const ApplySettings: FC<{ node: Node; busy: boolean }> = ({ node, busy }) => {
  const t = useTranslations('nodes');
  const errorText = useNodeErrorText();
  const job = useNodeJob(node.id);
  const offered =
    node.mode === 'byo' &&
    node.state === 'running' &&
    !runnerPaused(node) &&
    node.release &&
    // "Update node" does the same and moves to it.
    !newerRelease(node);
  if (!offered) return null;
  return (
    <div className="flex flex-col gap-2 border-t border-outline pt-4">
      <Body>{t('updates.applyHelp')}</Body>
      <Button
        variant="secondary"
        className="w-fit"
        loading={job.isPending}
        disabled={busy}
        onClick={() =>
          job.mutate(
            { command: 'upgrade' },
            { onSuccess: () => toast.success(t('updates.applied')) },
          )
        }
      >
        {t('updates.apply')}
      </Button>
      {job.error && <ErrorLine>{errorText(job.error, 'job')}</ErrorLine>}
    </div>
  );
};
