'use client';

import React, { type FC } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import '@/components/Button/Button.css';
import { DELETE_WHAT_IS_LEFT_URL } from '@/app/nodes/components/docs';
import { Body, ExternalLink, NodeSection } from '@/app/nodes/components/ui';
import { useNodesAccess } from '@/hooks/queries/useNodes';
import type { Node } from '@/types/node';
import { cloudShellOpenUrl, gcpRunnerCommand } from '@/utils/nodeLinks';
import { OpenStack } from './AwsSteps';
import { CloudShellCommand } from './GcpConsent';

/** The end of a node, and what its owner may still have to clean up. */
export const RetiredNotice: FC<{ node: Node }> = ({ node }) => {
  const t = useTranslations('nodes');
  const { allowed } = useNodesAccess();
  const managed = node.mode === 'managed';
  const cloudShellUrl = cloudShellOpenUrl(node.templateVersion);
  return (
    <NodeSection title={t(managed ? 'retired.managedTitle' : 'retired.byoTitle')}>
      <Body>{t(managed ? 'retired.managed' : 'retired.byo')}</Body>
      {!managed && (
        <>
          <Body>
            {t(node.cloud === 'gcp' ? 'retired.leftoversGcp' : 'retired.leftoversAws')}
          </Body>
          {node.aws && <OpenStack node={node} />}
          {/* A runner that never checked in never will now: no steps to promise. */}
          {node.gcp && cloudShellUrl && (
            <>
              <Body>{t('retired.removeRunner')}</Body>
              <CloudShellCommand
                href={cloudShellUrl}
                command={gcpRunnerCommand(node, 'remove')}
              />
            </>
          )}
          <p className="text-body-sm">
            <ExternalLink href={DELETE_WHAT_IS_LEFT_URL}>
              {t('retired.docs')}
            </ExternalLink>
          </p>
        </>
      )}
      {allowed && (
        <Link className="button primary w-fit" href="/nodes/new">
          {t('list.deploy')}
        </Link>
      )}
    </NodeSection>
  );
};
