'use client';

import React, { type FC } from 'react';
import { useTranslations } from 'next-intl';
import { Body, NodeSection, RICH, WithName } from '@/app/nodes/components/ui';
import { StatusChip, type StatusTone } from '@/components/StatusChip/StatusChip';
import { useFreshnessText } from '@/hooks/useFreshnessText';
import type { Node, NodeConnection } from '@/types/node';
import { cloudShellOpenUrl, gcpRunnerCommand, neverDeployed } from '@/utils/nodeLinks';
import { OpenStack } from '../AwsSteps';
import { CloudShellCommand } from '../GcpConsent';
import { RemoveFromDimo } from '../RemoveFromDimo';

const RUNNER: Record<NodeConnection['state'], { tone: StatusTone; labelKey: string }> = {
  'connected': { tone: 'on', labelKey: 'cloudAccess.connected' },
  'stale': { tone: 'pending', labelKey: 'cloudAccess.lastSeen' },
  'disconnected': { tone: 'off', labelKey: 'cloudAccess.disconnected' },
  'not-connected': { tone: 'off', labelKey: 'cloudAccess.notConnected' },
};

/** The runner in the customer's own account, and the ways to part with it. */
export const CloudAccess: FC<{ node: Node; byHand: boolean }> = ({ node, byHand }) => {
  const t = useTranslations('nodes');
  const { relativeTime } = useFreshnessText();
  const { state, lastPollAt } = node.connection;
  // Nothing keeps running yet, or stops.
  const unfinished = neverDeployed(node);
  const runner = RUNNER[state] ?? RUNNER['not-connected'];
  return (
    <NodeSection
      title={t('cloudAccess.title')}
      actions={
        <span className="flex items-center gap-2 text-label text-muted">
          {t('cloudAccess.connection')}
          <StatusChip tone={runner.tone}>
            {t(runner.labelKey, { time: relativeTime(lastPollAt) })}
          </StatusChip>
        </span>
      }
    >
      {node.aws && (
        <>
          <Body>
            {unfinished ? (
              t('connect.can.removeAws')
            ) : (
              <WithName
                text={t('cloudAccess.disconnectAws', { stackName: node.aws.stackName })}
                name={node.aws.stackName}
              />
            )}
          </Body>
          <OpenStack node={node} />
        </>
      )}
      {node.gcp && (
        <>
          <Body>
            {unfinished
              ? t.rich('connect.can.removeGcp', RICH)
              : t('cloudAccess.disconnectGcp')}
          </Body>
          <CloudShellCommand
            href={cloudShellOpenUrl(node.templateVersion)}
            command={gcpRunnerCommand(node, 'remove')}
          />
        </>
      )}
      <div className="flex flex-col gap-2 border-t border-outline pt-4">
        {!unfinished && <Body>{t('cloudAccess.leave')}</Body>}
        <RemoveFromDimo node={node} byHand={byHand} />
      </div>
    </NodeSection>
  );
};
