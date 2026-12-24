'use client';

import React, { type FC } from 'react';
import { useTranslations } from 'next-intl';
import '@/components/Button/Button.css';
import { DELETE_BY_HAND_URL, SUPPORT_EMAIL } from '@/app/nodes/components/docs';
import { RefusalText, useNodeErrorText } from '@/app/nodes/components/nodeErrorText';
import { stepLabelKey } from '@/app/nodes/components/steps';
import {
  Body,
  ErrorLine,
  ExternalButton,
  Hint,
  Notice,
  Verbatim,
  WithName,
} from '@/app/nodes/components/ui';
import { useNodeMessage } from '@/app/nodes/components/useNodeMessage';
import { Button } from '@/components/Button';
import { useNodeCreates, useNodeRun } from '@/hooks/queries/useNodes';
import { useNodeJob } from '@/hooks/useNodeActions';
import { useFreshnessText } from '@/hooks/useFreshnessText';
import type { JobCommand, Node, NodeState, Run, RunWithEvents } from '@/types/node';
import {
  deleteStopped,
  heldForUpdate,
  needsReconnect,
  runnerPaused,
} from '@/utils/nodeLinks';
import { REFUSED } from '@/utils/nodeMessages';
import { activeRun, finishesCreate, ownerRun } from '@/utils/nodePolling';
import { RemoveFromDimo } from './RemoveFromDimo';

interface Props {
  node: Node;
  runs: Run[] | undefined;
  // They never loaded, so what went wrong isn't known.
  runsFailed?: boolean;
  // node-control takes no job now, or it isn't known whether it does.
  busy?: boolean;
}

interface Shown {
  node: Node;
  // The newest run the owner asked for, leaving out a refused delete: it says
  // nothing about what failed before it, and the delete section explains it.
  lastRun: Run | undefined;
}

// Settled states a failed run can leave behind it. In deploying, a failed run
// means node-control is waiting to try again by itself.
const SETTLED: NodeState[] = ['running', 'needs-connection-update', 'disconnected'];

const wentWrong = (run: Run | undefined): run is Run =>
  run?.state === 'failed' || run?.state === 'refused';

const refusedDelete = (run: Run) => run.command === 'destroy' && run.state === 'refused';

// The run whose failure the page shows: a refused delete changed nothing.
const lastTried = (runs: Run[] | undefined): Run | undefined =>
  ownerRun(runs?.filter((run) => !refusedDelete(run)));

/**
 * Whether nodectl found the node without its saved state: no delete can work any
 * more, and only the owner can delete it, by hand. dimo-node's TestLostState keeps
 * these words in what nodectl says.
 */
export const deleteByHand = (node: Node, runs: Run[] | undefined): boolean => {
  const run = lastTried(runs);
  return (
    deleteStopped(node) &&
    run?.command === 'destroy' &&
    !!run.message?.includes('saved state is gone')
  );
};

// The retry is under way: how it goes is on the page's progress card.
const isRetrying = (run: Run | undefined): boolean =>
  (run?.command === 'create' || run?.command === 'upgrade') &&
  (run.state === 'queued' || run.state === 'running');

const isShown = ({ node, lastRun }: Shown): boolean =>
  (node.state === 'failed' && !isRetrying(lastRun)) ||
  (SETTLED.includes(node.state) && wentWrong(lastRun));

/** What the owner can do about it: only jobs node-control accepts now. */
const jobsFor = ({ node, lastRun }: Shown): JobCommand[] => {
  const failed = node.state === 'failed';
  const paused = runnerPaused(node);
  // The runner takes no job, and the notice above says how to resume it.
  if (paused) return [];
  if (deleteStopped(node)) return node.release ? ['verify'] : [];
  // No create ever finished here, or DIMO sorts out what a retry has to do.
  if (failed && (node.mode === 'managed' || !node.release)) return ['create'];
  if (!(failed || node.state === 'running')) return [];
  return [
    ...(lastRun?.command === 'upgrade' ? (['upgrade'] as const) : []),
    ...(lastRun?.command === 'verify' || failed ? (['verify'] as const) : []),
  ];
};

const JOB_LABELS: Partial<Record<JobCommand, string>> = {
  create: 'failed.retry',
  upgrade: 'failed.retryUpdate',
  verify: 'failed.checkAgain',
};

/** The label of a job's button, and what else to know about it. */
const jobCopy = (command: JobCommand, { node, lastRun }: Shown) => {
  const label = JOB_LABELS[command]!;
  const { release, availableRelease } = node;
  const tried = lastRun?.releaseSeq;
  if (command !== 'upgrade' || !release || !tried || tried <= release.seq) {
    return { label };
  }
  const offered = availableRelease?.seq ?? 0;
  if (offered === tried) return { label };
  // An update goes to the release on offer, and the one that failed isn't any more.
  return offered > tried
    ? { label: 'detail.update' }
    : { label: 'failed.repair', halted: release.name };
};

const JOB_TITLES: Record<JobCommand, true> = {
  create: true,
  upgrade: true,
  verify: true,
  destroy: true,
};

const failedStep = (run: RunWithEvents | undefined): string | undefined =>
  run?.events.findLast(({ step }) => step)?.step;

/** What went wrong on a node, and the way out of it. */
export const FailedBanner: FC<Props> = ({
  node,
  runs,
  runsFailed = false,
  busy = false,
}) => {
  const lastRun = lastTried(runs);
  // Its next job waits for a runner update: the update panel and the progress card
  // say so, and what failed before is no longer what the node waits for.
  const held = heldForUpdate(node) && activeRun(runs)?.state === 'queued';
  return !held && isShown({ node, lastRun }) ? (
    <Banner
      node={node}
      lastRun={lastRun}
      byHand={deleteByHand(node, runs)}
      runs={runs}
      runsFailed={runsFailed}
      busy={busy}
    />
  ) : null;
};

/**
 * Whether a first deploy that never finished left something in the owner's
 * account. A run names a step as it begins to make things: one that never did
 * ended in its first checks, or didn't start.
 */
const useBuiltSoFar = (node: Node, runs: Run[] | undefined): boolean => {
  const unfinished = node.mode === 'byo' && !node.release && !deleteStopped(node);
  const creates = useNodeCreates(node.id, unfinished ? runs : undefined);
  return creates.some(
    ({ state, events }) => state === 'succeeded' || events.some(({ step }) => step),
  );
};

const Banner: FC<
  Shown & Pick<Props, 'runs'> & { byHand: boolean; runsFailed: boolean; busy: boolean }
> = ({ node, runs, lastRun, byHand, runsFailed, busy }) => {
  const t = useTranslations('nodes');
  const errorText = useNodeErrorText();
  const { relativeTime } = useFreshnessText();
  const job = useNodeJob(node.id);
  const run = wentWrong(lastRun) ? lastRun : undefined;
  const step = failedStep(useNodeRun(node.id, run?.runId).data);
  const partWay = deleteStopped(node);
  const built = useBuiltSoFar(node, runs);
  // Said by the update panel above.
  const held = heldForUpdate(node);

  const title = () => {
    if (byHand) return t('failed.stateGone');
    if (partWay) return t('failed.deleteStopped');
    if (!run)
      return t(node.release || lastRun ? 'failed.nodeTitle' : 'failed.setupTitle');
    if (!(run.command in JOB_TITLES)) return t('failed.nodeTitle');
    const command = finishesCreate(node, run) ? 'create' : run.command;
    const labelKey = step && stepLabelKey(step);
    return step
      ? t(`failed.titleAt.${command}`, { step: labelKey ? t(labelKey) : step })
      : t(`failed.title.${command}`);
  };
  const nodeMessage = useNodeMessage();
  // What the node says and what its run says, once each: one that never ran has
  // nothing to add to the reason the node gives.
  const said = [
    run?.message === 'cancelled' && node.stateMessage
      ? null
      : nodeMessage(run?.message, { ...node, command: run?.command }),
    partWay || held || (run?.refusal && node.stateMessage?.startsWith(REFUSED))
      ? null
      : nodeMessage(node.stateMessage, node),
  ].filter((message) => message !== null);
  const reasons = said.filter(
    ({ text }, index) => said.findIndex((other) => other.text === text) === index,
  );
  const { lastPollAt } = node.connection;
  const offered = (byHand ? [] : jobsFor({ node, lastRun })).map((command) => ({
    command,
    ...jobCopy(command, { node, lastRun }),
  }));
  const halted = offered.find((copy) => copy.halted)?.halted;

  return (
    <Notice tone="negative" title={title()}>
      {run?.refusal && (
        <p className="text-body-sm text-fg">
          <RefusalText refusal={run.refusal} message={run.message} />
        </p>
      )}
      {reasons.map(({ text, verbatim }) =>
        verbatim ? (
          <Verbatim key={text} text={text} />
        ) : (
          <p key={text} className="text-body-sm text-fg">
            {text}
          </p>
        ),
      )}
      {!reasons.length && !partWay && !held && !run?.refusal && (
        <Body>{t(runsFailed ? 'failed.runsUnavailable' : 'failed.noDetail')}</Body>
      )}
      {node.state === 'failed' && needsReconnect(node) && (
        <Body>
          {lastPollAt
            ? t('failed.runnerAway', { time: relativeTime(lastPollAt) })
            : t('failed.runnerNeverSeen')}
        </Body>
      )}
      {halted && (
        <p className="text-body-sm text-fg">{t('failed.halted', { name: halted })}</p>
      )}
      {built && <p className="text-body-sm text-fg">{t('failed.built')}</p>}
      <div className="flex flex-wrap gap-2">
        {byHand && (
          <>
            <RemoveFromDimo node={node} byHand />
            <ExternalButton href={DELETE_BY_HAND_URL}>
              {t('failed.byHand')}
            </ExternalButton>
          </>
        )}
        {partWay && !byHand && (
          <a className="button primary w-fit" href="#delete-node">
            {t('failed.deleteAgain')}
          </a>
        )}
        {offered.map(({ command, label }) => (
          <Button
            key={command}
            variant={command === 'create' ? 'primary' : 'secondary'}
            loading={job.isPending && job.variables.command === command}
            disabled={job.isPending || busy}
            onClick={() => job.mutate({ command })}
          >
            {t(label)}
          </Button>
        ))}
        {built && (
          <a className="button secondary w-fit" href="#delete-node">
            {t('delete.button')}
          </a>
        )}
      </div>
      {partWay && !byHand && node.release && <Hint>{t('failed.checkAgainDelete')}</Hint>}
      {job.error && <ErrorLine>{errorText(job.error, 'job')}</ErrorLine>}
      <Hint>
        <WithName
          text={t('failed.help', { email: SUPPORT_EMAIL })}
          name={SUPPORT_EMAIL}
        />
      </Hint>
    </Notice>
  );
};
