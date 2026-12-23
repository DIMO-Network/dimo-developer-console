'use client';

import React, { type FC } from 'react';
import { useTranslations } from 'next-intl';
import { ConfirmAction } from '@/app/nodes/components/ConfirmAction';
import { USE_YOUR_NODE_URL } from '@/app/nodes/components/docs';
import { useNodeErrorText } from '@/app/nodes/components/nodeErrorText';
import { Body, ExternalLink, NodeSection, WithName } from '@/app/nodes/components/ui';
import { CopyableRow } from '@/components/CopyableRow';
import { useReplaceConnectLink } from '@/hooks/useNodeActions';
import type { Node } from '@/types/node';
import { NODES_CONNECT_PAGE_ENABLED } from '@/utils/featureFlags';

// The name a vehicle's public record carries: the customer's hostname, or on
// DIMO's cloud what every one of the node's addresses ends in.
const publicName = ({ hostname, hosts, id }: Node): string =>
  hostname ?? hosts[0]?.url.replace(/^https?:\/\/[^.]+\./, '').replace(/\/.*$/, '') ?? id;

export const ConnectVehicles: FC<{ node: Node }> = ({ node }) => {
  const t = useTranslations('nodes');
  const errorText = useNodeErrorText();
  const replace = useReplaceConnectLink(node.id);
  if (!node.connectUrl) return null;
  const hostname = publicName(node);
  return (
    <NodeSection title={t('connectVehicles.title')}>
      <CopyableRow value={node.connectUrl} breakable secret />
      <Body>
        {NODES_CONNECT_PAGE_ENABLED
          ? t('connectVehicles.drivers')
          : t('connectVehicles.fleet')}{' '}
        <ExternalLink href={USE_YOUR_NODE_URL}>
          {NODES_CONNECT_PAGE_ENABLED
            ? t('connectVehicles.fleetSeeHow')
            : t('connectVehicles.seeHow')}
        </ExternalLink>
      </Body>
      <Body>
        <WithName text={t('connectVehicles.public', { hostname })} name={hostname} />
      </Body>
      <ConfirmAction
        label={t('connectVehicles.replace')}
        variant="ghost"
        title={t('connectVehicles.replaceTitle')}
        subtitle={t('connectVehicles.replaceBody')}
        confirmLabel={t('connectVehicles.replace')}
        onConfirm={() => replace.mutateAsync()}
        errorText={(error) => errorText(error, 'update')}
      />
    </NodeSection>
  );
};
