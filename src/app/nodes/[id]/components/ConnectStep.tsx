'use client';

import React, { useEffect, useState, type FC } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { useNodeErrorText } from '@/app/nodes/components/nodeErrorText';
import { Spinner } from '@/app/nodes/components/Spinner';
import {
  allFound,
  lastCheckedAt,
  RecordsTable,
} from '@/app/nodes/components/RecordsTable';
import { BYO_STEPS } from '@/app/nodes/components/steps';
import {
  BadLink,
  Body,
  ErrorLine,
  Hint,
  NodeSection,
  RICH,
  WithName,
  WizardLayout,
} from '@/app/nodes/components/ui';
import { useAccountName } from '@/app/nodes/components/useAccountName';
import { useSafeAwsUrl, useSafeGcpCommand } from '@/app/nodes/NodeLinkSettings';
import { Button } from '@/components/Button';
import { CheckIcon } from '@/components/Icons';
import { SegmentedControl } from '@/components/SegmentedControl';
import { useConnectInfo } from '@/hooks/queries/useNodes';
import { useReconnect } from '@/hooks/useNodeActions';
import type { ConnectInfo, Node } from '@/types/node';
import {
  heldForUpdate,
  keyRotation,
  pasteSigningKey,
  safeCloudShellUrl,
} from '@/utils/nodeLinks';
import { CreateStackSteps, stackNameOf, UpdateStackSteps } from './AwsSteps';
import { CancelSetup } from './CancelSetup';
import { GcpBootstrapCommand, GcpConsentControls } from './GcpConsent';
import { StateNote } from './StateNote';
import { useGcpConsent, type GcpConsentControl } from './useGcpConsent';
import { useRecordsCheck } from './useRecordsCheck';

interface Props {
  node: Node;
  mode: 'connect' | 'update' | 'reconnect';
  // The page's one consent state; its own on the setup page, which has no other.
  consent?: GcpConsentControl;
  // The update is for DIMO's new signing key, where the node itself doesn't say.
  newKey?: boolean;
}

// Where a refused delete leads.
export const UPDATE_ID = 'update-connection';

/**
 * Connecting the runner in the customer's own account: the first time, for an
 * update of it, or again after it went away. Never for a node on DIMO's cloud,
 * whose runner is DIMO's.
 */
export const ConnectStep: FC<Props> = ({ node, mode, consent, newKey = false }) => {
  const own = useGcpConsent(node);
  const control = consent ?? own;
  if (mode === 'connect') return <Connect node={node} control={control} />;
  if (mode === 'update') return <Update node={node} control={control} newKey={newKey} />;
  return <Reconnect node={node} control={control} />;
};

interface ModeProps {
  node: Node;
  control: GcpConsentControl;
}

/** The script, with the consents to choose where the runner already had some. */
const GcpConnect: FC<{
  node: Node;
  connect: ConnectInfo;
  control: GcpConsentControl;
  withControls?: boolean;
}> = ({ node, connect, control, withControls }) => {
  const sent = connect.gcpCloudShellCommand;
  const command = useSafeGcpCommand(node)(sent, control.consent, true);
  const href = safeCloudShellUrl(connect.gcpCloudShellURL);
  if (!href || !command) return <BadLink command={!!href} />;
  return (
    <>
      {withControls && <GcpConsentControls {...control} />}
      <GcpBootstrapCommand
        node={node}
        href={href}
        sent={sent}
        control={control}
        connects
      />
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
  variant?: 'primary' | 'secondary';
}> = ({ label, reconnect, variant = 'primary' }) =>
  reconnect.error ? (
    <RetryLine error={reconnect.error} onRetry={() => reconnect.mutate()} />
  ) : (
    <Button
      variant={variant}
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
  const check = useRecordsCheck(node);
  const reconnect = useReconnect(node.id);
  const connect = info?.connect;
  const gcp = node.cloud === 'gcp';
  const accountId = node.aws?.expectedAccountId;
  const bound = useAccountName(node);
  // Fixed since the node was made, and nothing else on the page shows a slip in it.
  const entered = accountId ? t('detail.account.aws', { accountId }) : gcp && bound;
  const awsUrl = useSafeAwsUrl(node)('create', connect?.awsQuickCreateURL);
  const gcpCommand = useSafeGcpCommand(node)(
    connect?.gcpCloudShellCommand,
    control.consent,
    true,
  );
  // node-control sent something this page won't show: nothing here can go on.
  const refused =
    !!connect &&
    !(gcp ? safeCloudShellUrl(connect.gcpCloudShellURL) && gcpCommand : awsUrl);

  return (
    <WizardLayout
      trail={[{ label: node.id }]}
      title={t('wizard.connect')}
      steps={BYO_STEPS}
      current={3}
    >
      <StateNote node={node} />
      {/* They were found once, or this step wouldn't be here. */}
      {!allFound(node.records) && (
        <RecordsTable
          records={node.records}
          hostname={node.hostname ?? node.id}
          hostnameState={node.hostnameState}
          checkedAt={lastCheckedAt(node.records)}
          {...check.table}
          intro={
            <div className="flex flex-col gap-2">
              {check.error && <ErrorLine>{check.error}</ErrorLine>}
              <Body>{t('connect.recordsFirst')}</Body>
            </div>
          }
        />
      )}
      <NodeSection title={gcp ? t('connect.gcp.title') : t('connect.aws.title')}>
        <Body>{gcp ? t('connect.gcp.body') : t('connect.aws.body')}</Body>
        {!gcp && (
          <Body>
            <WithName
              text={t('connect.aws.stack', { stackName: stackNameOf(node) })}
              name={stackNameOf(node)}
            />
          </Body>
        )}
        {entered && <Body>{t('connect.entered', { account: entered })}</Body>}
        {!connect ? (
          <div className="flex flex-col gap-3">
            <Body>{t('connect.newLinkIntro')}</Body>
            <NewLink label={t('connect.newLink')} reconnect={reconnect} />
            <Hint>{t('connect.newLinkCancels')}</Hint>
          </div>
        ) : gcp && refused ? (
          <GcpConnect node={node} connect={connect} control={control} />
        ) : gcp ? (
          <>
            <Hint>{t('connect.gcp.tokenNote')}</Hint>
            <GcpConnect node={node} connect={connect} control={control} />
            <Hint>{t('connect.gcpConsentLater')}</Hint>
          </>
        ) : awsUrl ? (
          <>
            <Hint>{t('connect.aws.tokenNote')}</Hint>
            <CreateStackSteps node={node} href={awsUrl} />
          </>
        ) : (
          <BadLink />
        )}
        {!refused && (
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
        )}
      </NodeSection>
      {connect && !refused && (
        <NodeSection title={t('connect.trouble.title')}>
          <Body>
            {gcp ? t('connect.trouble.gcp') : t.rich('connect.trouble.aws', RICH)}
          </Body>
          {!gcp && <Body>{t.rich('connect.trouble.awsAgain', RICH)}</Body>}
          <NewLink
            label={t('connect.newLink')}
            reconnect={reconnect}
            variant="secondary"
          />
          <Hint>{t('connect.newLinkCancels')}</Hint>
        </NodeSection>
      )}
      <WhatDimoCanDo cloud={node.cloud} />
      <Hint>{t('records.setupExpires')}</Hint>
      <CancelSetup id={node.id} />
    </WizardLayout>
  );
};

const updateReason = (node: Node, newKey: boolean): string => {
  const gcp = node.cloud === 'gcp';
  if (newKey || keyRotation(node)) {
    return gcp ? 'connect.update.keyGcp' : 'connect.update.keyAws';
  }
  if (node.availableRelease) {
    return gcp ? 'connect.update.gcpRelease' : 'connect.update.awsRelease';
  }
  return gcp ? 'connect.update.gcpNext' : 'connect.update.awsNext';
};

const Update: FC<ModeProps & { newKey: boolean }> = ({ node, control, newKey }) => {
  const t = useTranslations('nodes');
  const { mutate, data, error, isPending } = useReconnect(node.id);
  // Its runner is connected and waits for no token, so asking on view cancels nothing.
  useEffect(() => mutate(), [mutate]);

  const gcp = node.cloud === 'gcp';
  const connect = data?.connect;
  const awsUrl = useSafeAwsUrl(node)('update', connect?.awsStackUpdateURL);

  return (
    <NodeSection id={UPDATE_ID} title={t('connect.update.title')}>
      <Body>
        {t(updateReason(node, newKey), { name: node.availableRelease?.name ?? '' })}
      </Body>
      <Hint>{t('runner.what')}</Hint>
      {error && <RetryLine error={error} onRetry={() => mutate()} />}
      {isPending && (
        <p role="status" className="flex">
          <Spinner />
        </p>
      )}
      {connect &&
        (gcp ? (
          <GcpConnect node={node} connect={connect} control={control} withControls />
        ) : awsUrl ? (
          <UpdateStackSteps
            node={node}
            href={awsUrl}
            signingKey={pasteSigningKey(connect)}
          />
        ) : (
          <BadLink />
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
        <Hint>{t('runner.what')}</Hint>
        {connect ? (
          <ReconnectLinks node={node} connect={connect} control={control} />
        ) : (
          <NewLink label={t('connect.reconnect.newLink')} reconnect={reconnect} />
        )}
        {/* A job that waits for the update starts by itself. */}
        {node.state === 'failed' && !heldForUpdate(node) && (
          <Body>{t('connect.reconnect.thenRetry')}</Body>
        )}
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
  const safeUrl = useSafeAwsUrl(node);
  const [chosen, setChosen] = useState<'update' | 'create'>('update');
  if (node.cloud === 'gcp') {
    return <GcpConnect node={node} connect={connect} control={control} withControls />;
  }
  const urls = {
    update: safeUrl('update', connect.awsStackUpdateURL),
    create: safeUrl('create', connect.awsQuickCreateURL),
  };
  const offered = (['update', 'create'] as const).filter((way) => urls[way]);
  if (!offered.length) return <BadLink />;
  // The owner knows whether the stack is still there; DIMO doesn't.
  const way = offered.includes(chosen) ? chosen : offered[0];
  const href = urls[way]!;
  const question = t('connect.reconnect.which', { stackName: stackNameOf(node) });
  return (
    <>
      <div role="group" aria-label={question} className="flex flex-col gap-2">
        <p className="text-body-sm text-fg">
          <WithName text={question} name={stackNameOf(node)} />
        </p>
        <SegmentedControl
          value={way}
          onChange={setChosen}
          options={offered.map((value) => ({
            value,
            label: t(`connect.reconnect.${value}`),
          }))}
        />
      </div>
      {way === 'update' ? (
        <UpdateStackSteps node={node} href={href} signingKey={pasteSigningKey(connect)} />
      ) : (
        <CreateStackSteps node={node} href={href} again />
      )}
    </>
  );
};

const WhatDimoCanDo: FC<{ cloud: Node['cloud'] }> = ({ cloud }) => {
  const t = useTranslations('nodes');
  return (
    <NodeSection title={t('connect.can.title')}>
      <ul className="flex list-disc flex-col gap-2 pl-5 text-body-sm text-fg">
        <li>{t('connect.can.manage')}</li>
        <li>{t(cloud === 'aws' ? 'connect.can.boundary' : 'connect.can.boundaryGcp')}</li>
        <li>{t('connect.can.noKeys')}</li>
        <li>
          {t.rich(
            cloud === 'aws' ? 'connect.can.consentAws' : 'connect.can.consentGcp',
            RICH,
          )}
        </li>
        <li>{t('connect.can.hostname')}</li>
      </ul>
      <Body>
        {t.rich(
          cloud === 'aws' ? 'connect.can.removeAws' : 'connect.can.removeGcp',
          RICH,
        )}
      </Body>
    </NodeSection>
  );
};
