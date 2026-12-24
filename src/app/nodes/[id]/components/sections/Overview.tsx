'use client';

import React, { type FC, type PropsWithChildren } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { SUPPORT_EMAIL } from '@/app/nodes/components/docs';
import { useNodeErrorText } from '@/app/nodes/components/nodeErrorText';
import { NodeStatusChip } from '@/app/nodes/components/NodeStatusChip';
import { ErrorLine, Hint, NodeSection, WithName } from '@/app/nodes/components/ui';
import { certificateRenews } from '@/app/nodes/components/RecordsTable';
import { useNodeMessage } from '@/app/nodes/components/useNodeMessage';
import { Button } from '@/components/Button';
import { FreshnessDot } from '@/components/FreshnessDot';
import { useMinuteClock } from '@/hooks/useMinuteClock';
import { useNodeJob } from '@/hooks/useNodeActions';
import type { Node } from '@/types/node';
import { neverDeployed, runnerPaused } from '@/utils/nodeLinks';

/** The release this node can move to, or null: none, or it is on its way out. */
export const newerRelease = ({ release, availableRelease, exportUntil, state }: Node) =>
  state !== 'retired' &&
  !exportUntil &&
  availableRelease &&
  release &&
  availableRelease.seq > release.seq
    ? availableRelease
    : null;

const Item: FC<PropsWithChildren<{ label: string }>> = ({ label, children }) => (
  <div className="flex min-w-0 flex-col gap-1">
    <dt className="text-label text-muted">{label}</dt>
    <dd className="break-words text-body-sm text-fg">{children}</dd>
  </div>
);

const useRunsOn = (node: Node): string => {
  const t = useTranslations('nodes');
  if (node.mode === 'managed') return t('detail.runsOnManaged');
  if (node.gcp) return t('detail.yours.gcp', { project: node.gcp.project });
  return node.aws?.accountId
    ? t('detail.yours.aws', { accountId: node.aws.accountId })
    : t('detail.yours.awsUnbound');
};

export const Overview: FC<{
  node: Node;
  // A run is going on: node-control takes no other job.
  busy?: boolean;
}> = ({ node, busy }) => {
  const t = useTranslations('nodes');
  const format = useFormatter();
  const now = useMinuteClock();
  const runsOn = useRunsOn(node);
  const nodeMessage = useNodeMessage();
  // Unless the page says it above, with what to do about it: a failed node's
  // banner, the paused notice, or the owner's panel to update the runner.
  const saidAbove =
    node.state === 'failed' ||
    runnerPaused(node) ||
    (node.mode === 'byo' && node.state === 'needs-connection-update');
  const message = saidAbove ? undefined : nodeMessage(node.stateMessage, node)?.text;

  return (
    <NodeSection title={t('detail.overview')}>
      <dl className="grid grid-cols-1 gap-4 rounded-card bg-control p-4 sm:grid-cols-2 lg:grid-cols-3">
        <Item label={t('detail.status')}>
          <span className="flex flex-col gap-1">
            {/* The chip's own fill is this grid's. */}
            <span className="[&>span]:bg-highest">
              <NodeStatusChip state={node.state} mode={node.mode} />
            </span>
            {message && (
              <Hint>
                <WithName text={message} name={SUPPORT_EMAIL} />
              </Hint>
            )}
          </span>
        </Item>
        <Item label={t('detail.runsOn')}>{runsOn}</Item>
        <Item label={t('detail.region')}>{node.region}</Item>
        <Item label={t('detail.release')}>{node.release?.name ?? '—'}</Item>
        <Item label={t('detail.lastHeartbeat')}>
          <FreshnessDot at={node.lastHeartbeatAt} now={now} />
        </Item>
        {(node.certificateNotAfter || !neverDeployed(node)) && (
          <Item
            label={t(
              certificateRenews(node) ? 'detail.certificate' : 'detail.certificateUntil',
            )}
          >
            {node.certificateNotAfter
              ? format.dateTime(new Date(node.certificateNotAfter), {
                  dateStyle: 'medium',
                })
              : '—'}
          </Item>
        )}
      </dl>
      <AvailableRelease node={node} busy={busy} />
    </NodeSection>
  );
};

const AvailableRelease: FC<{ node: Node; busy?: boolean }> = ({ node, busy }) => {
  const t = useTranslations('nodes');
  const errorText = useNodeErrorText();
  const job = useNodeJob(node.id);
  const release = newerRelease(node);
  if (!release) return null;
  const { name } = release;
  // The only case node-control takes an update in.
  const updatable = node.state === 'running' && !runnerPaused(node);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-body-sm text-fg">
          {node.mode === 'byo' && node.state === 'needs-connection-update'
            ? t('detail.updateAfterConnection', { name })
            : t('detail.available', { name })}
        </p>
        {updatable && (
          <Button
            loading={job.isPending}
            disabled={busy}
            onClick={() => job.mutate({ command: 'upgrade' })}
          >
            {t('detail.update')}
          </Button>
        )}
      </div>
      {job.error && <ErrorLine>{errorText(job.error, 'job')}</ErrorLine>}
    </div>
  );
};
