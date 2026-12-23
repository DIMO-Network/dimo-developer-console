'use client';

import React, { type FC } from 'react';
import { useTranslations } from 'next-intl';
import '@/components/Button/Button.css';
import { SUPPORT_EMAIL } from '@/app/nodes/components/docs';
import { RefusalText, useNodeErrorText } from '@/app/nodes/components/nodeErrorText';
import { stepLabelKey } from '@/app/nodes/components/steps';
import { Body, ErrorLine, Hint, Notice, Verbatim } from '@/app/nodes/components/ui';
import { Button } from '@/components/Button';
import { useNodeRun } from '@/hooks/queries/useNodes';
import { useNodeJob } from '@/hooks/useNodeActions';
import { useFreshnessText } from '@/hooks/useFreshnessText';
import type { JobCommand, Node, NodeState, Run, RunWithEvents } from '@/types/node';
import { deleteStopped, needsReconnect, runnerPaused } from '@/utils/nodeLinks';

interface Props {
  node: Node;
  // ownerRun(runs): never one of node-control's own checks.
  lastRun: Run | undefined;
}

// Settled states a failed run can leave behind it. In deploying, a failed run
// means node-control is waiting to try again by itself.
const SETTLED: NodeState[] = ['running', 'needs-connection-update', 'disconnected'];

const wentWrong = (run: Run | undefined): run is Run =>
  run?.state === 'failed' || run?.state === 'refused';

// The delete section says why a delete was refused, and what to do about it.
const refusedDelete = (run: Run) => run.command === 'destroy' && run.state === 'refused';

const isShown = ({ node, lastRun }: Props): boolean => {
  if (node.state === 'failed') return true;
  return SETTLED.includes(node.state) && wentWrong(lastRun) && !refusedDelete(lastRun);
};

/** What the owner can do about it: only jobs node-control accepts now. */
const jobsFor = ({ node, lastRun }: Props): JobCommand[] => {
  const failed = node.state === 'failed';
  const paused = runnerPaused(node);
  if (deleteStopped(node)) return node.release && !paused ? ['verify'] : [];
  // No create ever finished here, or DIMO sorts out what a retry has to do.
  if (failed && (node.mode === 'managed' || !node.release)) return ['create'];
  if (paused || !(failed || node.state === 'running')) return [];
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

const JOB_TITLES: Record<JobCommand, true> = {
  create: true,
  upgrade: true,
  verify: true,
  destroy: true,
};

const failedStep = (run: RunWithEvents | undefined): string | undefined =>
  run?.events.findLast(({ step }) => step)?.step;

/** What went wrong on a node, and the way out of it. */
export const FailedBanner: FC<Props> = (props) =>
  isShown(props) ? <Banner {...props} /> : null;

const Banner: FC<Props> = ({ node, lastRun }) => {
  const t = useTranslations('nodes');
  const errorText = useNodeErrorText();
  const { relativeTime } = useFreshnessText();
  const job = useNodeJob(node.id);
  const run = wentWrong(lastRun) && !refusedDelete(lastRun) ? lastRun : undefined;
  const step = failedStep(useNodeRun(node.id, run?.runId).data);
  const partWay = deleteStopped(node);

  const title = () => {
    if (partWay) return node.stateMessage;
    if (!run) return lastRun ? t('failed.nodeTitle') : t('failed.setupTitle');
    if (!(run.command in JOB_TITLES)) return t('failed.nodeTitle');
    const labelKey = step && stepLabelKey(step);
    return step
      ? t(`failed.titleAt.${run.command}`, { step: labelKey ? t(labelKey) : step })
      : t(`failed.title.${run.command}`);
  };
  const stateMessage =
    !partWay && node.stateMessage !== run?.message ? node.stateMessage : undefined;
  const { lastPollAt } = node.connection;

  return (
    <Notice tone="negative" title={title()}>
      {run?.refusal && (
        <p className="text-body-sm text-fg">
          <RefusalText refusal={run.refusal} message={run.message} />
        </p>
      )}
      {run?.message && <Verbatim text={run.message} />}
      {stateMessage && <Verbatim text={stateMessage} />}
      {!node.stateMessage && (run ? !run.refusal && !run.message : !lastRun) && (
        <Body>{t('failed.noDetail')}</Body>
      )}
      {node.state === 'failed' && needsReconnect(node) && (
        <Body>
          {lastPollAt
            ? t('failed.runnerAway', { time: relativeTime(lastPollAt) })
            : t('failed.runnerNeverSeen')}
        </Body>
      )}
      <div className="flex flex-wrap gap-2">
        {partWay && (
          <a className="button primary w-fit" href="#delete-node">
            {t('failed.deleteAgain')}
          </a>
        )}
        {jobsFor({ node, lastRun }).map((command) => (
          <Button
            key={command}
            variant={command === 'create' ? 'primary' : 'secondary'}
            loading={job.isPending && job.variables.command === command}
            disabled={job.isPending}
            onClick={() => job.mutate({ command })}
          >
            {t(JOB_LABELS[command]!)}
          </Button>
        ))}
      </div>
      {partWay && node.release && <Hint>{t('failed.checkAgainDelete')}</Hint>}
      {job.error && <ErrorLine>{errorText(job.error, 'job')}</ErrorLine>}
      <Hint>{t('failed.help', { email: SUPPORT_EMAIL })}</Hint>
    </Notice>
  );
};
