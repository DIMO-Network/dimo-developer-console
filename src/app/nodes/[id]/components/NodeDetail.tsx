'use client';

import React, { useEffect, useRef, useState, type FC } from 'react';
import classNames from 'classnames';
import '@/components/Button/Button.css';
import { useFormatter, useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { NodeBreadcrumbs } from '@/app/nodes/components/NodeBreadcrumbs';
import {
  allFound,
  certificateRenews,
  lastCheckedAt,
  RecordsGone,
  RecordsTable,
} from '@/app/nodes/components/RecordsTable';
import { Body, ErrorLine, Notice, WithName } from '@/app/nodes/components/ui';
import {
  neverLoaded,
  nodeKeys,
  useNodeRuns,
  useStaleNote,
} from '@/hooks/queries/useNodes';
import { useFreshnessText } from '@/hooks/useFreshnessText';
import type { Node } from '@/types/node';
import {
  heldForUpdate,
  hostnameElsewhere,
  losingHostname,
  needsReconnect,
  neverDeployed,
  runnerPaused,
} from '@/utils/nodeLinks';
import { activeRun, nodePollMs, ownerRun } from '@/utils/nodePolling';
import { ConnectStep } from './ConnectStep';
import { RunInProgress } from './DeployProgress';
import { ExportNotice } from './ExportNotice';
import { deleteByHand, FailedBanner } from './FailedBanner';
import { RetiredNotice } from './RetiredNotice';
import { RunnerPausedNotice } from './RunnerPausedNotice';
import { DomainIsYours } from './StateNote';
import { Addresses } from './sections/Addresses';
import { CloudAccess } from './sections/CloudAccess';
import { ConnectVehicles } from './sections/ConnectVehicles';
import { DeleteNode } from './sections/DeleteNode';
import { Notices } from './sections/Notices';
import { Overview } from './sections/Overview';
import { SupportAccess } from './sections/SupportAccess';
import { Updates } from './sections/Updates';
import { useRecordsCheck } from './useRecordsCheck';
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
  const t = useTranslations('nodes');
  const consent = useGcpConsent(node);
  const runs = useNodeRuns(node.id, { pollMs: nodePollMs(node.state) });
  const lastRun = ownerRun(runs.data);
  const active = activeRun(runs.data);
  useFreshNodeAfter(node.id, active?.runId);
  const stale = useStaleNote(runs);
  // Silence would read as "nothing is running", and a job may be under way.
  const unknown = !active && (neverLoaded(runs) || stale.show);
  const busy = !!active || unknown;
  // A delete was refused because the runner doesn't trust DIMO's new key.
  const [outdated, setOutdated] = useState(false);
  useEffect(() => setOutdated(false), [node.state]);
  const byo = node.mode === 'byo';
  const found = allFound(node.records);
  const byHand = deleteByHand(node, runs.data);
  return (
    <>
      <Attention node={node} consent={consent} outdated={outdated} />
      <FailedBanner
        node={node}
        runs={runs.data}
        runsFailed={neverLoaded(runs)}
        busy={busy}
      />
      {unknown && (
        <Notice title={t('progress.unknown')}>
          {node.mode === 'byo' && <Body>{t('progress.unknownKeep')}</Body>}
        </Notice>
      )}
      {active && (
        <RunInProgress
          node={node}
          run={active}
          runs={runs.data}
          staleAt={stale.show ? stale.at : null}
        />
      )}
      <Overview node={node} busy={busy} />
      <div
        className={classNames(
          'grid grid-cols-1 items-start gap-4',
          byo && found && 'xl:grid-cols-2',
        )}
      >
        <Addresses node={node} />
        {byo && <Records node={node} compact={found} />}
      </div>
      <ConnectVehicles node={node} />
      <Updates node={node} busy={busy} />
      <Notices node={node} />
      <SupportAccess node={node} control={consent} />
      {byo && <CloudAccess node={node} byHand={byHand} />}
      {/* No delete can work any more: the banner above says what to do. */}
      {!byHand && (
        <DeleteNode
          node={node}
          lastRun={lastRun}
          running={active?.state === 'running'}
          control={consent}
          outdated={outdated}
          onOutdated={setOutdated}
        />
      )}
    </>
  );
};

/** Asks for the node again when its run is over: the release may be another one. */
const useFreshNodeAfter = (id: string, activeId: string | undefined) => {
  const client = useQueryClient();
  const last = useRef(activeId);
  useEffect(() => {
    if (last.current && !activeId) {
      void client.invalidateQueries({ queryKey: nodeKeys.node(id) });
    }
    last.current = activeId;
  }, [client, id, activeId]);
};

/**
 * node-control gave its hostname up: the node gets no data, and only a new
 * ownership value brings it back. A node whose first deploy never finished has
 * no hosts yet; it got no data either, but its value stays.
 */
const hostnameLost = (node: Node): boolean =>
  node.hostnameState === 'moved' && !node.connectUrl && node.hosts.length > 0;

/** Its records are gone or lead elsewhere, and with them maybe its hostname. */
const HostnameNotice: FC<{ node: Node }> = ({ node }) => {
  const t = useTranslations('nodes');
  const hostname = node.hostname ?? node.id;
  if (hostnameElsewhere(node)) {
    return (
      <RecordsGone hostname={hostname} lost="elsewhere">
        <DomainIsYours />
      </RecordsGone>
    );
  }
  const lost = losingHostname(node)
    ? 'traffic'
    : hostnameLost(node)
      ? 'hostname'
      : 'records';
  return (
    <RecordsGone hostname={hostname} lost={lost}>
      <a className="button secondary w-fit" href="#records">
        {t('progress.viewRecords')}
      </a>
    </RecordsGone>
  );
};

/** What the node waits for, above everything else. */
const Attention: FC<{
  node: Node;
  consent: GcpConsentControl;
  outdated: boolean;
}> = ({ node, consent, outdated }) => {
  const t = useTranslations('nodes');
  const { relativeTime } = useFreshnessText();
  const byo = node.mode === 'byo';
  const { lastPollAt } = node.connection;
  return (
    <>
      {/* A failed node stays failed, also when its runner needs an update. */}
      {byo &&
        (node.state === 'needs-connection-update' ||
          // Reconnecting a runner that is gone updates it too.
          (heldForUpdate(node) && !needsReconnect(node)) ||
          (node.state === 'failed' && outdated)) && (
          <ConnectStep node={node} mode="update" consent={consent} newKey={outdated} />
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
      {(node.hostnameState === 'moved' || losingHostname(node)) && (
        <HostnameNotice node={node} />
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
  const check = useRecordsCheck(node);
  const hostname = node.hostname ?? node.id;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <RecordsTable
        id="records"
        records={node.records}
        hostname={hostname}
        // Said at the top of the page.
        hostnameState={null}
        checkedAt={lastCheckedAt(node.records)}
        compact={compact}
        // While all is well, node-control's own check every hour is enough.
        {...(!compact && check.table)}
        intro={check.error && <ErrorLine>{check.error}</ErrorLine>}
      >
        {certificateRenews(node) && !neverDeployed(node) && (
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
        )}
      </RecordsTable>
    </div>
  );
};
