'use client';

import React, { useEffect, useState, type FC } from 'react';
import { useTranslations } from 'next-intl';
import '@/components/Button/Button.css';
import { ConfirmAction } from '@/app/nodes/components/ConfirmAction';
import { RefusalText, useNodeErrorText } from '@/app/nodes/components/nodeErrorText';
import { Body, NodeSection, Notice, RICH } from '@/app/nodes/components/ui';
import { useFreshnessText } from '@/hooks/useFreshnessText';
import { useNodeJob } from '@/hooks/useNodeActions';
import type { Node, Run } from '@/types/node';
import { destroyRefusalReason } from '@/utils/nodeErrors';
import { cloudShellOpenUrl, needsReconnect, runnerPaused } from '@/utils/nodeLinks';
import { asNodeError } from '@/utils/nodeRequest';
import { StackSettingSteps } from '../AwsSteps';
import { ExportNotice } from '../ExportNotice';
import { UPDATE_ID } from '../ConnectStep';
import { AllowDestroyCheckbox, GcpBootstrapCommand } from '../GcpConsent';
import { ManagedDelete } from '../ManagedDelete';
import type { GcpConsentControl } from '../useGcpConsent';

interface Props {
  node: Node;
  // ownerRun(runs).
  lastRun: Run | undefined;
  // A run has started: node-control deletes nothing until it is over.
  running: boolean;
  control: GcpConsentControl;
  // A delete was refused until the runner is updated.
  outdated: boolean;
  onOutdated: (outdated: boolean) => void;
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
const DeleteByo: FC<Props> = ({
  node,
  lastRun,
  running,
  control,
  outdated,
  onOutdated,
}) => {
  const t = useTranslations('nodes');
  const errorText = useNodeErrorText();
  const { relativeTime } = useFreshnessText();
  const job = useNodeJob(node.id);
  // node-control said the account doesn't allow it, before a run was queued.
  const [consentMissing, setConsentMissing] = useState(false);
  useEffect(() => setConsentMissing(false), [node.state]);
  // The runner has said since that it does.
  const allowedNow = node.connection.allowDestroy === true;
  useEffect(() => {
    if (allowedNow) setConsentMissing(false);
  }, [allowedNow]);

  const { lastPollAt, state: runner } = node.connection;
  const what = t(node.gcp ? 'delete.byoGcp' : 'delete.byoAws');
  const allowed = allowedNow && !consentMissing;
  const refused =
    lastRun?.command === 'destroy' && lastRun.state === 'refused'
      ? lastRun.refusal
      : undefined;
  // Why the last delete was refused, unless that is put right.
  const refusal = refused === 'destroy-not-allowed' && allowed ? undefined : refused;
  const allowFirst = t(node.gcp ? 'delete.allowFirstGcp' : 'delete.allowFirstAws');

  const blocked = runnerPaused(node) ? (
    <Body>{t('delete.resumeFirst')}</Body>
  ) : running ? (
    <Body>{t('errors.busy')}</Body>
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
            confirmLabel={t('delete.button')}
            subtitle={allowed ? what : `${what} ${allowFirst}`}
            onConfirm={async () => {
              setConsentMissing(false);
              onOutdated(false);
              await job.mutateAsync({ command: 'destroy' });
            }}
            errorText={(thrown) => {
              // What to do about these is on the page, behind the modal.
              const reason = destroyRefusalReason(asNodeError(thrown));
              if (reason === 'consent') setConsentMissing(true);
              else if (reason === 'outdated') onOutdated(true);
              else return errorText(thrown, 'destroy');
              return null;
            }}
          />
        )
      }
    >
      {outdated && <UpdateFirst node={node} />}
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
          <Body>{what}</Body>
          <Body>{allowed ? t('delete.allowed') : allowFirst}</Body>
          {!node.gcp && !allowed && (
            <StackSettingSteps node={node} name="AllowDestroy" value="true">
              <p>{t.rich('delete.thenDelete', RICH)}</p>
            </StackSettingSteps>
          )}
          {/* Run once it is allowed, the script would turn it off again. */}
          {node.gcp && !allowed && (
            <>
              <AllowDestroyCheckbox {...control} />
              <GcpBootstrapCommand
                node={node}
                href={cloudShellOpenUrl(node.templateVersion)}
                sent={node.gcp.bootstrapCommand}
                control={control}
              />
              <Body>{t.rich('delete.thenDelete', RICH)}</Body>
            </>
          )}
        </>
      )}
    </NodeSection>
  );
};

/** What a delete waits for, and the way to it: the step at the top of the page. */
const UpdateFirst: FC<{ node: Node }> = ({ node }) => {
  const t = useTranslations('nodes');
  return (
    <Notice title={t('delete.notStarted')}>
      <Body>{t('errors.updateFirst')}</Body>
      {/* node-control asks for the update at the runner's next poll. */}
      {node.state === 'running' ? (
        <Body>{t('delete.updateSoon')}</Body>
      ) : (
        <a className="button secondary w-fit" href={`#${UPDATE_ID}`}>
          {t('delete.showUpdate')}
        </a>
      )}
    </Notice>
  );
};
