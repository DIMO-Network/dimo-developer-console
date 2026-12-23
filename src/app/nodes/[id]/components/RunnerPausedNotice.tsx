'use client';

import React, { type FC } from 'react';
import { useTranslations } from 'next-intl';
import { Body, Notice } from '@/app/nodes/components/ui';
import type { Node } from '@/types/node';
import { cloudShellOpenUrl, gcpResumeCommand } from '@/utils/nodeLinks';
import { StackSettingSteps } from './AwsSteps';
import { CloudShellCommand } from './GcpConsent';

/** The owner paused their runner: nothing happens on the node until they resume it. */
export const RunnerPausedNotice: FC<{ node: Node }> = ({ node }) => {
  const t = useTranslations('nodes');
  const resume = node.gcp && gcpResumeCommand(node.gcp.project);
  return (
    <Notice title={t('paused.title')}>
      <Body>
        {t('runner.what')} {t('paused.why')}
      </Body>
      <Body>{t('paused.body')}</Body>
      {node.aws && <StackSettingSteps node={node} name="RunnerPaused" value="false" />}
      {resume && (
        <CloudShellCommand
          href={cloudShellOpenUrl(node.templateVersion)}
          command={resume}
        />
      )}
    </Notice>
  );
};
