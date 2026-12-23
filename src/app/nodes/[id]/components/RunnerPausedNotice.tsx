'use client';

import React, { type FC } from 'react';
import { useTranslations } from 'next-intl';
import { Body, ExternalButton, Hint, Notice } from '@/app/nodes/components/ui';
import type { Node } from '@/types/node';
import {
  cloudFormationStacksUrl,
  cloudShellOpenUrl,
  gcpResumeCommand,
} from '@/utils/nodeLinks';
import { CloudShellCommand } from './GcpConsent';

/** The owner paused their runner: nothing happens on the node until they resume it. */
export const RunnerPausedNotice: FC<{ node: Node }> = ({ node }) => {
  const t = useTranslations('nodes');
  const resume = node.gcp && gcpResumeCommand(node.gcp.project);
  return (
    <Notice title={t('paused.title')}>
      <Body>{t('paused.body')}</Body>
      {node.aws && (
        <>
          <p className="break-words text-body-sm text-fg">
            {t('paused.awsSteps', { stackName: node.aws.stackName })}
          </p>
          <ExternalButton href={cloudFormationStacksUrl(node.region, node.aws.stackName)}>
            {t('paused.openCloudFormation')}
          </ExternalButton>
        </>
      )}
      {resume && (
        <CloudShellCommand
          href={cloudShellOpenUrl(node.templateVersion)}
          command={resume}
        />
      )}
      <Hint>{t('paused.why')}</Hint>
    </Notice>
  );
};
