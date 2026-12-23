'use client';

import React, { useEffect, useState, type FC } from 'react';
import { useTranslations } from 'next-intl';
import { ConfirmAction } from '@/app/nodes/components/ConfirmAction';
import { RefusalText, useNodeErrorText } from '@/app/nodes/components/nodeErrorText';
import { Body, ExternalButton, NodeSection, Notice } from '@/app/nodes/components/ui';
import { useFreshnessText } from '@/hooks/useFreshnessText';
import { useNodeJob } from '@/hooks/useNodeActions';
import type { Node, Run } from '@/types/node';
import { destroyRefusalReason } from '@/utils/nodeErrors';
import {
  cloudFormationStacksUrl,
  cloudShellOpenUrl,
  needsReconnect,
  runnerPaused,
} from '@/utils/nodeLinks';
import { asNodeError } from '@/utils/nodeRequest';
import { ExportNotice } from '../ExportNotice';
import { AllowDestroyCheckbox, GcpBootstrapCommand } from '../GcpConsent';
import { ManagedDelete } from '../ManagedDelete';
import type { GcpConsentControl } from '../useGcpConsent';

interface Props {
  node: Node;
  // ownerRun(runs).
  lastRun: Run | undefined;
  control: GcpConsentControl;
}

// The failed banner links here.
const SECTION_ID = 'delete-node';

export const DeleteNode: FC<Props> = (props) =>
  props.node.mode === 'managed' ? (
    <DeleteManaged node={props.node} />
  ) : (
    <DeleteByo {...props} />
  );

const DeleteManaged: FC<{ node: Node }> = ({ node }) => {
  const t = useTranslations('nodes');
  return (
    <NodeSection
      id={SECTION_ID}
      title={t('delete.section')}
      actions={<ManagedDelete node={node} />}
    >
      <Body>{node.exportUntil ? t('delete.started') : t('delete.managed')}</Body>
      <ExportNotice exportUntil={node.exportUntil} />
    </NodeSection>
  );
};

/**
 * Deletes a node in the customer's own cloud, through their runner: it has to
 * be there, running, and allowed to.
 */
const DeleteByo: FC<Props> = ({ node, lastRun, control }) => {
  const t = useTranslations('nodes');
  const errorText = useNodeErrorText();
  const { relativeTime } = useFreshnessText();
  const job = useNodeJob(node.id);
  // node-control said the account doesn't allow it, before a run was queued.
  const [consentMissing, setConsentMissing] = useState(false);
  useEffect(() => setConsentMissing(false), [node.state]);

  const refusal =
    lastRun?.command === 'destroy' && lastRun.state === 'refused'
      ? lastRun.refusal
      : undefined;
  const { lastPollAt, state: runner } = node.connection;
  const subtitle = node.gcp
    ? t('delete.byoGcp')
    : t('delete.byoAws', { stackName: node.aws?.stackName ?? `dimo-node-${node.id}` });

  const blocked = runnerPaused(node) ? (
    <Body>{t('delete.resumeFirst')}</Body>
  ) : runner !== 'connected' ? (
    <Body>
      {lastPollAt
        ? t('delete.reconnectFirst', { time: relativeTime(lastPollAt) })
        : t('delete.reconnectFirstNever')}{' '}
      {needsReconnect(node) ? t('delete.reconnectAbove') : t('delete.reconnectLater')}
    </Body>
  ) : null;

  return (
    <NodeSection
      id={SECTION_ID}
      title={t('delete.section')}
      actions={
        !blocked && (
          <ConfirmAction
            label={t('delete.button')}
            variant="destructive-ghost"
            title={t('delete.title', { id: node.id })}
            subtitle={subtitle}
            onConfirm={async () => {
              setConsentMissing(false);
              await job.mutateAsync({ command: 'destroy' });
            }}
            errorText={(thrown) => {
              // How to allow it is on the page, behind the modal.
              if (destroyRefusalReason(asNodeError(thrown)) === 'consent') {
                setConsentMissing(true);
                return null;
              }
              return errorText(thrown, 'destroy');
            }}
          />
        )
      }
    >
      {consentMissing || refusal === 'destroy-not-allowed' ? (
        <Notice title={t('delete.refusedTitle')}>
          <Body>{t('delete.refusedBody')}</Body>
        </Notice>
      ) : (
        refusal && (
          <Notice title={t('delete.refusedTitle')}>
            <p className="text-body-sm text-muted">
              <RefusalText refusal={refusal} message={lastRun?.message} />
            </p>
          </Notice>
        )
      )}
      {blocked ?? (
        <>
          <Body>{subtitle}</Body>
          {node.aws && (
            <ExternalButton
              href={cloudFormationStacksUrl(node.region, node.aws.stackName)}
            >
              {t('paused.openCloudFormation')}
            </ExternalButton>
          )}
          {node.gcp && (
            <>
              <AllowDestroyCheckbox {...control} />
              <GcpBootstrapCommand
                href={cloudShellOpenUrl(node.templateVersion)}
                base={node.gcp.bootstrapCommand}
                consent={control.consent}
              />
            </>
          )}
        </>
      )}
    </NodeSection>
  );
};
