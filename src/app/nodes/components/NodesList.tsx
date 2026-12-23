'use client';

import React, { type FC } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import '@/components/Button/Button.css';
import { PlusIcon } from '@heroicons/react/24/outline';
import { Loader } from '@/components/Loader';
import { StatusChip } from '@/components/StatusChip/StatusChip';
import { Table } from '@/components/Table';
import type { IColumn } from '@/components/Table/Column';
import { useNodes, useNodesAccess, useStaleNote } from '@/hooks/queries/useNodes';
import type { Node } from '@/types/node';
import { useNodeErrorText } from './nodeErrorText';
import { NodeStatusChip } from './NodeStatusChip';
import { CLOUD_NAMES } from './regions';
import { StaleNote } from './StaleNote';
import { NodeSection } from './ui';

const DeployLink = () => {
  const t = useTranslations('nodes');
  return (
    <Link className="button primary w-fit" href="/nodes/new">
      <PlusIcon aria-hidden="true" className="size-4" />
      {t('list.deploy')}
    </Link>
  );
};

// Where apps ask the node for data, or the hostname it will answer at.
const addressOf = ({ hosts, hostname }: Node): string => {
  const dq = hosts.find(({ service }) => service === 'dq')?.url;
  return dq?.replace(/^https?:\/\//, '').replace(/\/$/, '') ?? hostname ?? '—';
};

const Address: FC<{ node: Node }> = ({ node }) => (
  <span className="font-mono text-code text-muted">{addressOf(node)}</span>
);

export const NodesList: FC = () => {
  const t = useTranslations('nodes');
  const errorText = useNodeErrorText();
  const { allowed } = useNodesAccess();
  const query = useNodes();
  const stale = useStaleNote(query);
  const { data: nodes, isLoading, error } = query;

  const columns: IColumn[] = [
    {
      name: 'id',
      label: t('list.columns.node'),
      className: 'pr-4',
      render: (node: Node) => (
        <span className="flex flex-col gap-0.5">
          <Link
            href={`/nodes/${node.id}`}
            className="break-normal font-semibold text-ink underline-offset-2 wrap-anywhere hover:underline"
          >
            {node.id}
          </Link>
          <span className="md:hidden">
            <Address node={node} />
          </span>
        </span>
      ),
    },
    {
      name: 'mode',
      label: t('list.columns.runsOn'),
      className: 'hidden pr-4 md:table-cell',
      render: ({ mode, cloud, region }: Node) => (
        <span className="break-normal">
          {mode === 'managed'
            ? t('list.runsOn.managed', { region })
            : t('list.runsOn.byo', { cloud: CLOUD_NAMES[cloud] ?? cloud, region })}
        </span>
      ),
    },
    {
      name: 'hostname',
      label: t('list.columns.address'),
      // Under the name on a phone.
      className: 'hidden pr-4 md:table-cell',
      render: (node: Node) => <Address node={node} />,
    },
    {
      name: 'state',
      label: t('list.columns.status'),
      render: ({ state, mode, hostnameState }: Node) => (
        <span className="flex flex-wrap gap-1.5">
          <NodeStatusChip state={state} mode={mode} />
          {hostnameState === 'moved' && (
            <StatusChip tone="error">{t('list.recordsGone')}</StatusChip>
          )}
        </span>
      ),
    },
    {
      name: 'release',
      label: t('list.columns.release'),
      className: 'hidden md:table-cell',
      render: ({ release }: Node) => release?.name ?? '—',
    },
  ];

  const empty = nodes?.length === 0;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-body-sm text-muted">{t('list.intro')}</p>
      {stale.show && <StaleNote at={stale.at} />}
      {isLoading && <Loader isLoading />}
      {!nodes && error && (
        <p
          role="alert"
          className="rounded-card bg-negative-soft p-4 text-body-sm text-negative"
        >
          {t('errors.load')} {errorText(error)}
        </p>
      )}
      {empty && (
        <div className="flex w-full flex-col items-center justify-center rounded-card bg-card p-10 text-center">
          <p className="text-card-title text-ink">{t('list.empty.title')}</p>
          <p className="mb-5 mt-1 text-body-sm text-muted">{t('list.empty.body')}</p>
          {allowed && <DeployLink />}
        </div>
      )}
      {nodes && !empty && (
        <NodeSection
          title={t('list.title')}
          actions={
            allowed ? (
              <DeployLink />
            ) : (
              <p className="text-label text-muted">{t('list.createNotAllowed')}</p>
            )
          }
        >
          <div className="-mx-4 -my-4">
            <Table columns={columns} data={nodes} />
          </div>
        </NodeSection>
      )}
    </div>
  );
};
