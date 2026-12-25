'use client';

import React, { type FC } from 'react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import '@/components/Button/Button.css';
import { PlusIcon } from '@heroicons/react/24/outline';
import { BreakableText } from '@/components/BreakableText';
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
import { NodeSection, WithName } from './ui';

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
  <BreakableText text={addressOf(node)} className="font-mono text-code text-muted" />
);

const Status: FC<{ node: Node }> = ({
  node: { state, mode, hostnameState, exportUntil },
}) => {
  const t = useTranslations('nodes');
  const format = useFormatter();
  return (
    <span className="flex flex-wrap gap-1.5">
      <NodeStatusChip state={state} mode={mode} />
      {hostnameState === 'moved' && (
        <StatusChip tone="error">{t('list.recordsGone')}</StatusChip>
      )}
      {/* On DIMO's cloud a deleted node runs on until then. */}
      {exportUntil && state !== 'destroying' && state !== 'retired' && (
        <StatusChip tone="error">
          {t('list.deletedOn', {
            date: format.dateTime(new Date(exportUntil), { dateStyle: 'medium' }),
          })}
        </StatusChip>
      )}
    </span>
  );
};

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
            className="whitespace-nowrap font-semibold text-ink underline-offset-2 hover:underline"
          >
            {node.id}
          </Link>
          {/* Where the card is narrow the other columns go under the name. */}
          <span className="flex flex-col gap-1.5 @3xl:hidden">
            <Address node={node} />
            <Status node={node} />
          </span>
        </span>
      ),
    },
    {
      name: 'mode',
      label: t('list.columns.runsOn'),
      className: 'hidden pr-4 @3xl:table-cell',
      render: ({ mode, cloud, region }: Node) => (
        <span className="break-normal">
          <WithName
            name={region}
            text={
              mode === 'managed'
                ? t('list.runsOn.managed', { region })
                : t('list.runsOn.byo', { cloud: CLOUD_NAMES[cloud] ?? cloud, region })
            }
          />
        </span>
      ),
    },
    {
      name: 'hostname',
      label: t('list.columns.address'),
      className: 'hidden pr-4 @3xl:table-cell',
      render: (node: Node) => <Address node={node} />,
    },
    {
      name: 'state',
      label: t('list.columns.status'),
      className: 'hidden pr-4 @3xl:table-cell',
      render: (node: Node) => <Status node={node} />,
    },
    {
      name: 'release',
      label: t('list.columns.release'),
      className: 'hidden @3xl:table-cell',
      render: ({ release }: Node) => (
        <span className="whitespace-nowrap">{release?.name ?? '—'}</span>
      ),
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
          <div className="@container -mx-4 -my-4 overflow-x-auto">
            <Table columns={columns} data={nodes} />
          </div>
        </NodeSection>
      )}
    </div>
  );
};
