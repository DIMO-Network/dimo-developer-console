'use client';

import React, { useState, type FC } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { CheckIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { NodeBreadcrumbs } from '@/app/nodes/components/NodeBreadcrumbs';
import {
  allFound,
  lastCheckedAt,
  RecordsTable,
} from '@/app/nodes/components/RecordsTable';
import {
  continueFrom,
  finishedSteps,
  runProgress,
  type ProgressRow,
} from '@/app/nodes/components/runProgress';
import { Spinner } from '@/app/nodes/components/Spinner';
import { CREATE_STEPS, stepLabelKey, UPGRADE_STEPS } from '@/app/nodes/components/steps';
import { StaleNote } from '@/app/nodes/components/StaleNote';
import { SUPPORT_EMAIL } from '@/app/nodes/components/docs';
import {
  Body,
  ErrorLine,
  Hint,
  NodeSection,
  RICH,
  WithName,
} from '@/app/nodes/components/ui';
import { useAccountName } from '@/app/nodes/components/useAccountName';
import { useNodeMessage } from '@/app/nodes/components/useNodeMessage';
import { Button } from '@/components/Button';
import { CollapsibleSection } from '@/components/CollapsibleSection';
import { Loader } from '@/components/Loader';
import {
  neverLoaded,
  useNodeCreates,
  useNodeRun,
  useNodeRuns,
  useStaleNote,
} from '@/hooks/queries/useNodes';
import type { Node, Run, RunCommand, RunEvent, RunWithEvents } from '@/types/node';
import { heldForUpdate, runnerPaused } from '@/utils/nodeLinks';
import { finishesCreate, ownerRun } from '@/utils/nodePolling';
import { stackNameOf } from './AwsSteps';
import { ConnectStep } from './ConnectStep';
import { ExportNotice } from './ExportNotice';
import { ManagedDelete } from './ManagedDelete';
import { RemoveFromDimo } from './RemoveFromDimo';
import { RunnerPausedNotice, StopDeleteNotice } from './RunnerPausedNotice';
import { useGcpConsent } from './useGcpConsent';

// A row is a step nodectl reports, or a wait of node-control's own (a message key).
type Row = ProgressRow & { labelKey?: string };

const wait = (labelKey: string): Row => ({
  step: labelKey,
  labelKey,
  status: 'current',
  at: null,
});
const upcoming = (steps: string[]): Row[] =>
  steps.map((step) => ({ step, status: 'upcoming', at: null }));

interface Progress {
  rows: Row[];
  // Where in the run's own steps it is; not while node-control waits.
  counter?: { index: number; total: number };
}

/** Between the two parts of a create, which go to the runner as two runs. */
const betweenParts = (node: Node, run: RunWithEvents): boolean =>
  run.command === 'create' &&
  run.state === 'succeeded' &&
  runProgress(run, node.cloud).total < CREATE_STEPS[node.cloud].length;

/**
 * What the runs before this one finished of the same create: the most any of
 * them did, and the last one's log.
 */
const useEarlierRuns = (
  node: Node,
  runs: Run[] | undefined,
  run: RunWithEvents | Run | undefined,
) => {
  const earlier =
    run?.command === 'create'
      ? (runs ?? []).filter(
          ({ command, queuedAt }) =>
            command === 'create' && Date.parse(queuedAt) < Date.parse(run.queuedAt),
        )
      : [];
  const loaded = useNodeCreates(node.id, earlier);
  const finished = loaded
    .map((one) => finishedSteps(one, node.cloud))
    .reduce((most, one) => (one.length > most.length ? one : most), []);
  const last = ownerRun(earlier)?.runId;
  const events = loaded.find(({ runId }) => runId === last)?.events ?? [];
  return { finished, events };
};

const progressOf = (
  node: Node,
  run: RunWithEvents | undefined,
  finished: ProgressRow[],
): Progress => {
  const created = CREATE_STEPS[node.cloud];

  if (node.state === 'destroying') {
    if (!run || !isThisDelete(run)) {
      return { rows: [{ step: 'destroy', status: 'current', at: null }] };
    }
    const { rows } = runProgress(run, node.cloud);
    return {
      rows: rows.map((row) =>
        row.status === 'upcoming' ? { ...row, status: 'current' } : row,
      ),
    };
  }
  if (node.state === 'pending-connect') return { rows: [wait('progress.preparing')] };

  const planned = run?.command === 'upgrade' ? UPGRADE_STEPS : created;
  const waitAfter = (done: ProgressRow[], labelKey: string): Progress => ({
    rows: [...done, wait(labelKey), ...upcoming(planned.slice(done.length))],
  });
  if (heldForUpdate(node)) return waitAfter(finished, 'progress.waitingUpdate');
  if (!run || run.state === 'queued') return waitAfter(finished, 'progress.queued');
  if (run.state === 'failed' || run.state === 'refused') {
    const own = finishedSteps(run, node.cloud);
    return waitAfter(own.length > finished.length ? own : finished, 'progress.waiting');
  }

  const { rows, index, total } = continueFrom(runProgress(run, node.cloud), finished);
  if (betweenParts(node, run)) {
    // It goes on by itself, but not without the owner's records.
    const between = allFound(node.records)
      ? 'progress.dnsBetween'
      : 'progress.recordsBetween';
    return { rows: [...rows, wait(between), ...upcoming(created.slice(total))] };
  }
  return { rows, counter: index > 0 ? { index, total } : undefined };
};

const RUN_TITLES: Record<RunCommand, string> = {
  create: 'progress.title.deploying',
  upgrade: 'progress.title.updating',
  destroy: 'progress.title.deleting',
  verify: 'progress.title.checking',
  drift: 'progress.title.checking',
  preview: 'progress.title.checking',
};

const runOnly = (node: Node, run: RunWithEvents, finished: ProgressRow[]): Progress => {
  if (run.state === 'queued') {
    const held =
      heldForUpdate(node) ||
      (node.mode === 'byo' && node.state === 'needs-connection-update');
    const why = runnerPaused(node) ? 'queuedPaused' : held ? 'waitingUpdate' : 'queued';
    const { rows } = runProgress(run, node.cloud);
    return {
      rows: [...finished, wait(`progress.${why}`), ...rows.slice(finished.length)],
    };
  }
  const { rows, index, total } = continueFrom(runProgress(run, node.cloud), finished);
  // A check reports no steps.
  if (!rows.length) return { rows: [wait('progress.checking')] };
  return { rows, counter: index > 0 ? { index, total } : undefined };
};

/** A run on a node that otherwise stays as it is: an update, or a check. */
export const RunInProgress: FC<{
  node: Node;
  run: Run;
  // All of the node's, this one among them.
  runs: Run[] | undefined;
  // Since when the list it is from didn't load.
  staleAt: number | null;
}> = ({ node, run, runs, staleAt }) => {
  const t = useTranslations('nodes');
  const query = useNodeRun(node.id, run.runId);
  const stale = useStaleNote(query);
  const { data = { ...run, events: [] } } = query;
  const { finished } = useEarlierRuns(node, runs, run);
  const command = finishesCreate(node, run) ? 'create' : run.command;
  return (
    <ProgressCard
      title={t(RUN_TITLES[command] ?? 'progress.title.checking', { id: node.id })}
      progress={runOnly(node, data, finished)}
      failed={neverLoaded(query)}
      staleAt={stale.show ? stale.at : staleAt}
      // One that waits can wait for ever, and there is nothing to cut off.
      stateMessage={
        node.mode === 'byo' && data.state === 'running' && t('progress.keepRunner')
      }
    />
  );
};

// A node turns destroying minutes before its delete is queued. Until then the
// newest run is one before it, a delete that failed included.
const isThisDelete = ({ command, state }: Run): boolean =>
  command === 'destroy' && state !== 'failed' && state !== 'refused';

/** What is happening to a node while it is being set up or deleted. */
export const DeployProgress: FC<{ node: Node }> = ({ node }) => {
  const t = useTranslations('nodes');
  const consent = useGcpConsent(node);
  const runs = useNodeRuns(node.id);
  const latest = ownerRun(runs.data);
  const latestRun = useNodeRun(node.id, latest?.runId);
  const run = latestRun.data;
  const earlier = useEarlierRuns(node, runs.data, latest);
  const staleRuns = useStaleNote(runs);
  const staleRun = useStaleNote(latestRun);
  const failed = neverLoaded(runs) || neverLoaded(latestRun);
  const paused = runnerPaused(node);
  const held = heldForUpdate(node);
  const message = useNodeMessage()(node.stateMessage, node);
  const deleting = node.state === 'destroying';
  const byo = node.mode === 'byo';
  // The runner has the delete. Pausing no longer stops it.
  const begun = !!latest && isThisDelete(latest) && latest.state !== 'queued';
  const quiet = neverPolled(node, latest);
  // Nothing goes on by itself: it waits for the owner, or for a runner that never came.
  const waiting =
    paused ||
    held ||
    quiet ||
    (!deleting && !!run && betweenParts(node, run) && !allFound(node.records));
  const loading = runs.isLoading || (!!latest && !run);
  // Until a run has said something, what the one before it said.
  const log = run?.events.length ? run.events : earlier.events;

  return (
    <>
      <NodeBreadcrumbs trail={[{ label: node.id }]} />
      <div className="flex flex-col gap-4">
        <ExportNotice exportUntil={node.exportUntil} />
        {paused && <RunnerPausedNotice node={node} />}
        {byo && deleting && !paused && !begun && <StopDeleteNotice node={node} />}
        {held && <ConnectStep node={node} mode="update" consent={consent} />}
        <ProgressCard
          title={t(deleting ? 'progress.title.deleting' : 'progress.title.deploying', {
            id: node.id,
          })}
          progress={loading ? undefined : progressOf(node, run, earlier.finished)}
          failed={failed}
          staleAt={staleRun.show ? staleRun.at : staleRuns.show ? staleRuns.at : null}
          // Unless a panel above says it, and what to do.
          stateMessage={
            !paused &&
            !held &&
            (message ? (
              <WithName text={message.text} name={SUPPORT_EMAIL} />
            ) : (
              quiet &&
              t.rich(
                node.cloud === 'gcp'
                  ? 'progress.runnerQuietGcp'
                  : 'progress.runnerQuietAws',
                { ...RICH, stackName: stackNameOf(node) },
              )
            ))
          }
          closing={node.stateMessage?.startsWith(CLOSING)}
        />
        {!!run && !!log.length && (!deleting || isThisDelete(run)) && (
          <CollapsibleSection
            title={t(deleting ? 'progress.deleteLog' : 'progress.log')}
            defaultOpen
          >
            <ol className="flex flex-col gap-1 px-5 pb-4">
              {log.map((event, index) => (
                <LogLine key={index} event={event} />
              ))}
            </ol>
          </CollapsibleSection>
        )}
        {byo && !deleting && <BoundTo node={node} />}
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          {byo && <Records node={node} />}
          {!waiting && (
            <NodeSection title={t('progress.leave.title')}>
              <Body>
                {t(deleting ? 'progress.leave.bodyDeleting' : 'progress.leave.body')}
              </Body>
            </NodeSection>
          )}
        </div>
        {!deleting && <ManagedDelete node={node} />}
      </div>
    </>
  );
};

// The runner asks for its job once a minute.
const QUIET_MS = 3 * 60_000;

/**
 * Whether the runner connected and never asked for the deploy. Its stack most
 * likely rolled back after that, and node-control gives it half an hour.
 */
const neverPolled = (node: Node, run: Run | undefined): boolean =>
  node.mode === 'byo' &&
  node.state === 'deploying' &&
  !node.connection.lastPollAt &&
  run?.state === 'queued' &&
  Date.now() - Date.parse(run.queuedAt) > QUIET_MS;

const CLOSING = 'AWS allows closing this account';

const ProgressCard: FC<{
  title: string;
  progress: Progress | undefined;
  // The run never loaded, so where it is isn't known.
  failed: boolean;
  // Since when nothing newer loaded.
  staleAt: number | null;
  stateMessage?: React.ReactNode;
  // DIMO waits until AWS lets it close the account.
  closing?: boolean;
}> = ({ title, progress, failed, staleAt, stateMessage, closing }) => {
  const t = useTranslations('nodes');
  if (failed) {
    return (
      <NodeSection title={title}>
        <ErrorLine>{t('progress.unavailable')}</ErrorLine>
        {stateMessage && <Body>{stateMessage}</Body>}
      </NodeSection>
    );
  }
  if (!progress) {
    return (
      <NodeSection title={title}>
        <Loader isLoading />
        {stateMessage && <Body>{stateMessage}</Body>}
      </NodeSection>
    );
  }
  const { rows, counter } = progress;
  const done = rows.filter(({ status }) => status === 'done').length;
  const reached = counter?.index ?? done;
  const total = counter?.total ?? rows.length;
  // Under the row in progress, or the last one when none is.
  const current = rows.findIndex(({ status }) => status === 'current');
  const noteAt = current === -1 ? rows.length - 1 : current;

  return (
    <NodeSection
      title={title}
      actions={
        counter && (
          <span className="text-label text-muted">{t('progress.counter', counter)}</span>
        )
      }
    >
      {staleAt !== null && <StaleNote at={staleAt} />}
      <div
        role="progressbar"
        aria-label={title}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={reached}
        className="h-1.5 overflow-hidden rounded-full bg-control"
      >
        <div
          className="h-full rounded-full bg-progress-fill transition-[width]"
          style={{ width: `${total ? (reached / total) * 100 : 0}%` }}
        />
      </div>
      <ol className="flex flex-col divide-y divide-outline border-t border-outline">
        {rows.map((row, index) => (
          <StepRow key={row.step} row={row}>
            {index === noteAt && stateMessage && (
              <>
                <Hint>{stateMessage}</Hint>
                {closing && <Hint>{t('progress.closingWait')}</Hint>}
              </>
            )}
          </StepRow>
        ))}
      </ol>
    </NodeSection>
  );
};

const STEP_ICON: Record<ProgressRow['status'], React.ReactNode> = {
  done: <CheckIcon aria-hidden="true" className="size-4 text-positive" />,
  failed: <XMarkIcon aria-hidden="true" className="size-4 text-negative" />,
  current: <Spinner />,
  upcoming: (
    <span
      aria-hidden="true"
      className="block size-2 rounded-full border border-control-border"
    />
  ),
};
const STEP_TEXT: Record<ProgressRow['status'], string> = {
  done: 'text-fg',
  failed: 'font-semibold text-ink',
  current: 'font-semibold text-ink',
  upcoming: 'text-muted',
};

const StepRow: FC<React.PropsWithChildren<{ row: Row }>> = ({ row, children }) => {
  const t = useTranslations('nodes');
  const format = useFormatter();
  const labelKey = row.labelKey ?? stepLabelKey(row.step);
  return (
    <li
      aria-current={row.status === 'current' ? 'step' : undefined}
      className="flex items-start gap-3 py-3"
    >
      <span className="flex size-5 shrink-0 items-center justify-center">
        {STEP_ICON[row.status]}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className={`break-words text-body-sm ${STEP_TEXT[row.status]}`}>
          {labelKey ? t(labelKey) : row.step}
        </span>
        {children}
      </div>
      {row.at && row.status !== 'current' && (
        <time dateTime={row.at} className="shrink-0 text-body-sm text-muted">
          {format.dateTime(new Date(row.at), { hour: '2-digit', minute: '2-digit' })}
        </time>
      )}
    </li>
  );
};

const LogLine: FC<{ event: RunEvent }> = ({ event }) => {
  const format = useFormatter();
  const time = format.dateTime(new Date(event.time), {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  return (
    <li className="whitespace-pre-wrap break-words font-mono text-code text-fg">
      {[time, event.step, event.state, event.message].filter(Boolean).join('  ')}
    </li>
  );
};

/** The account the deploy goes into: how an owner spots a setup link someone else used. */
const BoundTo: FC<{ node: Node }> = ({ node }) => {
  const t = useTranslations('nodes');
  const account = useAccountName(node);
  if (!account) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-2">
      <p className="text-body-sm text-fg">{t('progress.boundTo', { account })}</p>
      <RemoveFromDimo node={node} label={t('progress.notYours')} />
    </div>
  );
};

const Records: FC<{ node: Node }> = ({ node }) => {
  const t = useTranslations('nodes');
  const [open, setOpen] = useState(false);
  return (
    <div className={open ? 'flex flex-col gap-4 lg:col-span-2' : 'flex flex-col gap-4'}>
      <RecordsTable
        id="records"
        records={node.records}
        hostname={node.hostname ?? node.id}
        hostnameState={node.hostnameState}
        checkedAt={lastCheckedAt(node.records)}
        compact={!open}
        actions={
          <Button variant="secondary" aria-expanded={open} onClick={() => setOpen(!open)}>
            {t(open ? 'progress.hideRecords' : 'progress.viewRecords')}
          </Button>
        }
      >
        <Body>{t('progress.keepChecking')}</Body>
      </RecordsTable>
    </div>
  );
};
