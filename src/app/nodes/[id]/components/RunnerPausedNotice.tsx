'use client';

import React, { type FC } from 'react';
import { useTranslations } from 'next-intl';
import { SUPPORT_EMAIL } from '@/app/nodes/components/docs';
import { Body, Notice, WithName } from '@/app/nodes/components/ui';
import type { Node } from '@/types/node';
import { cloudShellOpenUrl, gcpRunnerCommand } from '@/utils/nodeLinks';
import { StackSettingSteps } from './AwsSteps';
import { CloudShellCommand } from './GcpConsent';

/** The owner paused their runner: nothing happens on the node until they resume it. */
export const RunnerPausedNotice: FC<{ node: Node }> = ({ node }) => {
  const t = useTranslations('nodes');
  return (
    <Notice title={t('paused.title')}>
      <Body>
        {t('runner.what')} {t('paused.why')}
      </Body>
      <Body>{t('paused.body')}</Body>
      <PauseSteps node={node} paused={false} />
    </Notice>
  );
};

/**
 * A delete that its owner may not have asked for: until it has begun, only they
 * can stop it, and they have minutes. The mail about the delete leads here.
 */
export const StopDeleteNotice: FC<{ node: Node }> = ({ node }) => {
  const t = useTranslations('nodes');
  return (
    <Notice title={t('paused.stopTitle')}>
      <Body>{t('paused.stopBody')}</Body>
      <PauseSteps node={node} paused />
      <Body>
        <WithName
          text={t('paused.stopThen', { email: SUPPORT_EMAIL })}
          name={SUPPORT_EMAIL}
        />
      </Body>
    </Notice>
  );
};

/** Pausing the runner, or resuming it, in the owner's own cloud account. */
const PauseSteps: FC<{ node: Node; paused: boolean }> = ({ node, paused }) => (
  <>
    {node.aws && (
      <StackSettingSteps node={node} name="RunnerPaused" value={String(paused)} />
    )}
    {node.gcp && (
      <CloudShellCommand
        href={cloudShellOpenUrl(node.templateVersion)}
        command={gcpRunnerCommand(node, paused ? 'pause' : 'resume')}
      />
    )}
  </>
);
