'use client';

import React, { useEffect, type FC, type PropsWithChildren } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { SUPPORT_EMAIL } from '@/app/nodes/components/docs';
import { useNodeErrorText } from '@/app/nodes/components/nodeErrorText';
import { Spinner } from '@/app/nodes/components/Spinner';
import { BYO_STEPS } from '@/app/nodes/components/steps';
import {
  Body,
  ErrorLine,
  ExternalButton,
  Hint,
  NodeSection,
  WizardLayout,
} from '@/app/nodes/components/ui';
import { useAccountName } from '@/app/nodes/components/useAccountName';
import { Button } from '@/components/Button';
import { CopyableRow } from '@/components/CopyableRow';
import { CheckIcon } from '@/components/Icons';
import { useConnectInfo } from '@/hooks/queries/useNodes';
import { useReconnect } from '@/hooks/useNodeActions';
import type { ConnectInfo, Node } from '@/types/node';
import {
  keyRotation,
  pasteSigningKey,
  safeAwsConsoleUrl,
  safeCloudShellUrl,
} from '@/utils/nodeLinks';
import { CancelSetup } from './CancelSetup';
import { GcpBootstrapCommand, GcpConsentControls } from './GcpConsent';
import { useGcpConsent, type GcpConsentControl } from './useGcpConsent';

interface Props {
  node: Node;
  mode: 'connect' | 'update' | 'reconnect';
  // The page's one consent state; its own on the setup page, which has no other.
  consent?: GcpConsentControl;
}

/**
 * Connecting the runner in the customer's own account: the first time, for an
 * update of it, or again after it went away. Never for a node on DIMO's cloud,
 * whose runner is DIMO's.
 */
export const ConnectStep: FC<Props> = ({ node, mode, consent }) => {
  const own = useGcpConsent(node);
  const control = consent ?? own;
  if (mode === 'connect') return <Connect node={node} control={control} />;
  if (mode === 'update') return <Update node={node} control={control} />;
  return <Reconnect node={node} control={control} />;
};

interface ModeProps {
  node: Node;
  control: GcpConsentControl;
}

const stackNameOf = (node: Node) => node.aws?.stackName ?? `dimo-node-${node.id}`;

const BadLink = () => {
  const t = useTranslations('nodes');
  return <ErrorLine>{t('connect.badLink', { email: SUPPORT_EMAIL })}</ErrorLine>;
};

/** The key to paste if CloudFormation leaves it empty. */
const PasteKey: FC<{ connect: ConnectInfo }> = ({ connect }) => {
  const t = useTranslations('nodes');
  const key = pasteSigningKey(connect);
  if (!key) return null;
  return (
    <div className="flex flex-col gap-2">
      <Body>{t('connect.pasteKey')}</Body>
      <CopyableRow value={key} />
    </div>
  );
};

/** The script, with the consents to choose where the runner already had some. */
const GcpConnect: FC<{
  connect: ConnectInfo;
  control: GcpConsentControl;
  withControls?: boolean;
}> = ({ connect, control, withControls }) => {
  const t = useTranslations('nodes');
  const href = safeCloudShellUrl(connect.gcpCloudShellURL);
  return (
    <>
      {withControls && <GcpConsentControls {...control} />}
      {!href && <BadLink />}
      {connect.gcpCloudShellCommand && (
        <GcpBootstrapCommand
          href={href}
          base={connect.gcpCloudShellCommand}
          consent={control.consent}
          note={t('connect.gcp.openNote')}
        />
      )}
    </>
  );
};

const RetryLine: FC<{ error: unknown; onRetry: () => void }> = ({ error, onRetry }) => {
  const tCommon = useTranslations('common');
  const errorText = useNodeErrorText();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <ErrorLine>{errorText(error, 'connect')}</ErrorLine>
      <Button variant="secondary" onClick={onRetry}>
        {tCommon('actions.retry')}
      </Button>
    </div>
  );
};

/**
 * Asks for new links on a click, never by itself: node-control cancels the
 * link before, and a stack may be being created from it.
 */
const NewLink: FC<{
  label: string;
  reconnect: ReturnType<typeof useReconnect>;
}> = ({ label, reconnect }) =>
  reconnect.error ? (
    <RetryLine error={reconnect.error} onRetry={() => reconnect.mutate()} />
  ) : (
    <Button
      className="w-fit"
      loading={reconnect.isPending}
      onClick={() => reconnect.mutate()}
    >
      {label}
    </Button>
  );

const Connect: FC<ModeProps> = ({ node, control }) => {
  const t = useTranslations('nodes');
  const info = useConnectInfo(node.id);
  const reconnect = useReconnect(node.id);
  const connect = info?.connect;
  const gcp = node.cloud === 'gcp';
  const awsUrl = safeAwsConsoleUrl(connect?.awsQuickCreateURL);

  return (
    <WizardLayout
      trail={[{ label: node.id }]}
      title={t('wizard.connect')}
      steps={BYO_STEPS}
      current={3}
    >
      <NodeSection title={gcp ? t('connect.gcp.title') : t('connect.aws.title')}>
        <Body>
          {gcp
            ? t('byo.gcpProjectHelp')
            : t('connect.aws.body', { stackName: stackNameOf(node) })}
        </Body>
        {!connect ? (
          <div className="flex flex-col gap-3">
            <Body>{t('connect.newLinkIntro')}</Body>
            <NewLink label={t('connect.newLink')} reconnect={reconnect} />
            <Hint>{t('connect.newLinkCancels')}</Hint>
          </div>
        ) : gcp ? (
          <>
            <GcpConnect connect={connect} control={control} />
            <Hint>{t('connect.gcpConsentLater')}</Hint>
          </>
        ) : (
          <>
            <Hint>{t('connect.aws.tokenNote')}</Hint>
            <ExternalButton href={awsUrl} variant="primary">
              {t('connect.aws.open')}
            </ExternalButton>
            {!awsUrl && <BadLink />}
          </>
        )}
        <p role="status" className="flex items-center gap-2 text-body-sm text-fg">
          {node.connection.state === 'connected' ? (
            <>
              <CheckIcon />
              {t('connect.connected')}
            </>
          ) : (
            <>
              <Spinner />
              {t('connect.waiting')}
            </>
          )}
        </p>
      </NodeSection>
      <WhatDimoCanDo cloud={node.cloud} />
      <Hint>{t('records.setupExpires')}</Hint>
      <CancelSetup id={node.id} />
    </WizardLayout>
  );
};

const updateReason = (node: Node): string => {
  const gcp = node.cloud === 'gcp';
  if (keyRotation(node)) {
    return gcp ? 'connect.update.keyGcp' : 'connect.update.keyAws';
  }
  if (node.availableRelease) {
    return gcp ? 'connect.update.gcpRelease' : 'connect.update.awsRelease';
  }
  return gcp ? 'connect.update.gcpNext' : 'connect.update.awsNext';
};

const Update: FC<ModeProps> = ({ node, control }) => {
  const t = useTranslations('nodes');
  const { mutate, data, error, isPending } = useReconnect(node.id);
  // No token is made for an update, so asking on view cancels nothing.
  useEffect(() => mutate(), [mutate]);

  const gcp = node.cloud === 'gcp';
  const connect = data?.connect;
  const awsUrl = safeAwsConsoleUrl(connect?.awsStackUpdateURL);

  return (
    <NodeSection title={t('connect.update.title')}>
      <Body>{t(updateReason(node), { name: node.availableRelease?.name ?? '' })}</Body>
      {error && <RetryLine error={error} onRetry={() => mutate()} />}
      {isPending && (
        <p role="status" className="flex">
          <Spinner />
        </p>
      )}
      {connect &&
        (gcp ? (
          <GcpConnect connect={connect} control={control} withControls />
        ) : (
          <>
            <ExternalButton href={awsUrl} variant="primary">
              {t('connect.aws.open')}
            </ExternalButton>
            {!awsUrl && <BadLink />}
            <PasteKey connect={connect} />
          </>
        ))}
    </NodeSection>
  );
};

const Reconnect: FC<ModeProps> = ({ node, control }) => {
  const t = useTranslations('nodes');
  const format = useFormatter();
  const account = useAccountName(node);
  const reconnect = useReconnect(node.id);
  const { lastPollAt } = node.connection;
  // Only what this click returned: a link kept from the setup is used up.
  const connect = reconnect.data?.connect;

  return (
    <>
      <NodeSection title={t('connect.reconnect.title')}>
        <Body>
          {lastPollAt
            ? t('connect.reconnect.lastSeen', {
                time: format.dateTime(new Date(lastPollAt), {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }),
              })
            : t('connect.reconnect.neverSeen')}{' '}
          {account && t('connect.reconnect.sameAccount', { account })}
        </Body>
        {connect ? (
          <ReconnectLinks node={node} connect={connect} control={control} />
        ) : (
          <NewLink label={t('connect.reconnect.newLink')} reconnect={reconnect} />
        )}
        {node.state === 'failed' && <Body>{t('connect.reconnect.thenRetry')}</Body>}
      </NodeSection>
      <WhatDimoCanDo cloud={node.cloud} />
    </>
  );
};

const ReconnectLinks: FC<ModeProps & { connect: ConnectInfo }> = ({
  node,
  connect,
  control,
}) => {
  const t = useTranslations('nodes');
  if (node.cloud === 'gcp') {
    return <GcpConnect connect={connect} control={control} withControls />;
  }
  const createUrl = safeAwsConsoleUrl(connect.awsQuickCreateURL);
  const updateUrl = safeAwsConsoleUrl(connect.awsStackUpdateURL);
  if (!createUrl && !updateUrl) return <BadLink />;
  return (
    <>
      {createUrl && (
        <Choice text={t('connect.reconnect.recreate', { stackName: stackNameOf(node) })}>
          <ExternalButton href={createUrl} variant="primary">
            {t('connect.aws.open')}
          </ExternalButton>
        </Choice>
      )}
      {updateUrl && (
        <Choice text={t('connect.reconnect.updateStack')}>
          <ExternalButton href={updateUrl}>
            {t('connect.reconnect.openUpdate')}
          </ExternalButton>
          <PasteKey connect={connect} />
        </Choice>
      )}
    </>
  );
};

const Choice: FC<PropsWithChildren<{ text: string }>> = ({ text, children }) => (
  <div className="flex flex-col gap-2">
    <p className="text-body-sm text-fg">{text}</p>
    {children}
  </div>
);

const WhatDimoCanDo: FC<{ cloud: Node['cloud'] }> = ({ cloud }) => {
  const t = useTranslations('nodes');
  return (
    <NodeSection title={t('connect.can.title')}>
      <ul className="flex list-disc flex-col gap-2 pl-5 text-body-sm text-fg">
        <li>{t('connect.can.manage')}</li>
        {cloud === 'aws' && <li>{t('connect.can.boundary')}</li>}
        <li>{t('connect.can.noKeys')}</li>
        <li>{t('connect.can.consent')}</li>
      </ul>
      <Body>{t('connect.can.removeAccess')}</Body>
    </NodeSection>
  );
};
