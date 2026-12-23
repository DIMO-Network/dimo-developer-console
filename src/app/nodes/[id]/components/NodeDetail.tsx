'use client';

import React, { type FC } from 'react';
import classNames from 'classnames';
import { useFormatter, useTranslations } from 'next-intl';
import { NodeBreadcrumbs } from '@/app/nodes/components/NodeBreadcrumbs';
import { lastCheckedAt, RecordsTable } from '@/app/nodes/components/RecordsTable';
import { Body, WithName } from '@/app/nodes/components/ui';
import { neverLoaded, useNodeRuns } from '@/hooks/queries/useNodes';
import { useFreshnessText } from '@/hooks/useFreshnessText';
import type { Node } from '@/types/node';
import { needsReconnect, runnerPaused } from '@/utils/nodeLinks';
import { nodePollMs, ownerRun } from '@/utils/nodePolling';
import { ConnectStep } from './ConnectStep';
import { ExportNotice } from './ExportNotice';
import { FailedBanner } from './FailedBanner';
import { RetiredNotice } from './RetiredNotice';
import { RunnerPausedNotice } from './RunnerPausedNotice';
import { Addresses } from './sections/Addresses';
import { CloudAccess } from './sections/CloudAccess';
import { ConnectVehicles } from './sections/ConnectVehicles';
import { DeleteNode } from './sections/DeleteNode';
import { Notices } from './sections/Notices';
import { Overview } from './sections/Overview';
import { SupportAccess } from './sections/SupportAccess';
import { Updates } from './sections/Updates';
import { useGcpConsent, type GcpConsentControl } from './useGcpConsent';

/** A node past its setup: what it is, what it needs, and everything to change. */
export const NodeDetail: FC<{ node: Node }> = ({ node }) => (
  <>
    <NodeBreadcrumbs trail={[{ label: node.id }]} />
    <div className="flex flex-col gap-4">
      {node.state === 'retired' ? (
        <>
          <RetiredNotice node={node} />
          <Overview node={node} />
        </>
      ) : (
        <LiveNode node={node} />
      )}
    </div>
  </>
);

const LiveNode: FC<{ node: Node }> = ({ node }) => {
  const consent = useGcpConsent(node);
  const runs = useNodeRuns(node.id, { pollMs: nodePollMs(node.state) });
  const lastRun = ownerRun(runs.data);
  const byo = node.mode === 'byo';
  const allFound = node.records.every(({ status }) => status === 'found');
  return (
    <>
      <Attention node={node} consent={consent} />
      <FailedBanner node={node} runs={runs.data} runsFailed={neverLoaded(runs)} />
      <Overview node={node} />
      <div
        className={classNames(
          'grid grid-cols-1 items-start gap-4',
          byo && allFound && 'xl:grid-cols-2',
        )}
      >
        <Addresses node={node} />
        {byo && <Records node={node} compact={allFound} />}
      </div>
      <ConnectVehicles node={node} />
      <Updates node={node} />
      <Notices node={node} />
      <SupportAccess node={node} control={consent} />
      {byo && <CloudAccess node={node} />}
      <DeleteNode node={node} lastRun={lastRun} control={consent} />
    </>
  );
};

/** What the node waits for, above everything else. */
const Attention: FC<{ node: Node; consent: GcpConsentControl }> = ({ node, consent }) => {
  const t = useTranslations('nodes');
  const { relativeTime } = useFreshnessText();
  const byo = node.mode === 'byo';
  const { lastPollAt } = node.connection;
  return (
    <>
      {byo && node.state === 'needs-connection-update' && (
        <ConnectStep node={node} mode="update" consent={consent} />
      )}
      {needsReconnect(node) && (
        <ConnectStep node={node} mode="reconnect" consent={consent} />
      )}
      {/* A node on DIMO's cloud has DIMO's runner: nothing for the owner to do. */}
      {!byo && node.state === 'needs-connection-update' && (
        <Body>{t('detail.managedUpdating')}</Body>
      )}
      {!byo && node.state === 'disconnected' && (
        <Body>
          {lastPollAt
            ? t('detail.managedDisconnected', { time: relativeTime(lastPollAt) })
            : t('detail.managedNeverHeard')}
        </Body>
      )}
      {runnerPaused(node) && <RunnerPausedNotice node={node} />}
      <ExportNotice exportUntil={node.exportUntil} />
    </>
  );
};

/** Compact while all is well; the names and values to add back when it isn't. */
const Records: FC<{ node: Node; compact: boolean }> = ({ node, compact }) => {
  const t = useTranslations('nodes');
  const format = useFormatter();
  const hostname = node.hostname ?? node.id;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <RecordsTable
        id="records"
        records={node.records}
        hostname={hostname}
        hostnameState={node.hostnameState}
        checkedAt={lastCheckedAt(node.records)}
        compact={compact}
      >
        <Body>
          <WithName
            name={hostname}
            text={
              node.certificateNotAfter
                ? t('detail.certificateRenews', {
                    hostname,
                    date: format.dateTime(new Date(node.certificateNotAfter), {
                      dateStyle: 'medium',
                    }),
                  })
                : t('detail.certificateLater', { hostname })
            }
          />
        </Body>
      </RecordsTable>
    </div>
  );
};
