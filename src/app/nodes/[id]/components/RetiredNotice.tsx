'use client';

import React, { type FC } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import '@/components/Button/Button.css';
import { CUSTOMER_DOCS_URL } from '@/app/nodes/components/docs';
import {
  Body,
  ExternalButton,
  ExternalLink,
  NodeSection,
} from '@/app/nodes/components/ui';
import { useNodesAccess } from '@/hooks/queries/useNodes';
import type { Node } from '@/types/node';
import {
  cloudFormationStacksUrl,
  cloudShellOpenUrl,
  gcpRemoveCommand,
} from '@/utils/nodeLinks';
import { CloudShellCommand } from './GcpConsent';

/** The end of a node, and what its owner may still have to clean up. */
export const RetiredNotice: FC<{ node: Node }> = ({ node }) => {
  const t = useTranslations('nodes');
  const { allowed } = useNodesAccess();
  const managed = node.mode === 'managed';
  return (
    <NodeSection title={t(managed ? 'retired.managedTitle' : 'retired.byoTitle')}>
      <Body>{t(managed ? 'retired.managed' : 'retired.byo')}</Body>
      {!managed && (
        <>
          <Body>
            {t(node.cloud === 'gcp' ? 'retired.leftoversGcp' : 'retired.leftoversAws')}
          </Body>
          {node.aws && (
            <ExternalButton
              href={cloudFormationStacksUrl(node.region, node.aws.stackName)}
            >
              {t('paused.openCloudFormation')}
            </ExternalButton>
          )}
          {node.gcp && (
            <CloudShellCommand
              href={cloudShellOpenUrl(node.templateVersion)}
              command={gcpRemoveCommand(node.gcp.bootstrapCommand)}
            />
          )}
          <p className="text-body-sm">
            <ExternalLink href={CUSTOMER_DOCS_URL}>{t('retired.docs')}</ExternalLink>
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
