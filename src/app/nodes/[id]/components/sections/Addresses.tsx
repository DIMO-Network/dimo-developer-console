'use client';

import React, { type FC } from 'react';
import { useTranslations } from 'next-intl';
import { USE_YOUR_NODE_URL } from '@/app/nodes/components/docs';
import { serviceLabelKey } from '@/app/nodes/components/services';
import { Body, ExternalLink, NodeSection } from '@/app/nodes/components/ui';
import { CopyButton } from '@/components/CopyButton';
import { Table } from '@/components/Table';
import type { IColumn } from '@/components/Table/Column';
import type { Node, NodeHost } from '@/types/node';

export const Addresses: FC<{ node: Node }> = ({ node }) => {
  const t = useTranslations('nodes');
  const columns: IColumn[] = [
    {
      name: 'service',
      label: t('detail.service'),
      className: 'pr-4',
      render: ({ service }: NodeHost) => {
        const labelKey = serviceLabelKey(service);
        return (
          <span className="break-normal text-muted">
            {labelKey ? t(labelKey) : service}
          </span>
        );
      },
    },
    {
      name: 'url',
      label: t('detail.address'),
      render: ({ url }: NodeHost) => {
        const address = url.replace(/^https?:\/\//, '').replace(/\/$/, '');
        return (
          <span className="flex items-center gap-2">
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="min-w-0 font-mono text-code text-ink underline-offset-2 hover:underline"
            >
              {address}
            </a>
            <CopyButton
              value={url}
              ariaLabel={t('detail.copyAddress', { address })}
              className="shrink-0"
            />
          </span>
        );
      },
    },
  ];
  return (
    <NodeSection title={t('detail.addresses')}>
      <Body>
        {t('detail.startsEmpty')}{' '}
        <ExternalLink href={USE_YOUR_NODE_URL}>{t('detail.useYourNode')}</ExternalLink>
      </Body>
      {node.hosts.length ? (
        <div className="-mx-4 -my-4">
          <Table columns={columns} data={node.hosts} />
        </div>
      ) : (
        <Body>{t('detail.noAddresses')}</Body>
      )}
    </NodeSection>
  );
};
