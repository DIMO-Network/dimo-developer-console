'use client';

import React, { type FC, type PropsWithChildren, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { BreakableText } from '@/components/BreakableText';
import { Button } from '@/components/Button';
import { CopyButton } from '@/components/CopyButton';
import { Table } from '@/components/Table';
import type { IColumn } from '@/components/Table/Column';
import { useFreshnessText } from '@/hooks/useFreshnessText';
import type { DnsRecord, HostnameState, Node } from '@/types/node';
import { RecordStatusChip } from './NodeStatusChip';
import { NodeSection, Notice, WithName } from './ui';
import { useNodeMessage } from './useNodeMessage';

interface Props {
  records: DnsRecord[];
  hostname: string;
  // 'moved' puts a notice above the table; null where the page has it elsewhere.
  hostnameState: HostnameState | null;
  checkedAt: string | null;
  onCheckNow?: () => void;
  checking?: boolean;
  // "Check now" is off for a while after node-control said to slow down.
  checkDisabled?: boolean;
  // What each record is for and its status, without the names and values.
  compact?: boolean;
  id?: string;
  actions?: ReactNode;
  // Between the title and the table.
  intro?: ReactNode;
  // Under the table.
  children?: ReactNode;
}

/** When a node's records were last looked up: the newest check among them. */
export const lastCheckedAt = (records: DnsRecord[]): string | null =>
  records.reduce<string | null>(
    (latest, { checkedAt }) =>
      checkedAt && (!latest || Date.parse(checkedAt) > Date.parse(latest))
        ? checkedAt
        : latest,
    null,
  );

/** Whether the last look found every record; a node on DIMO's cloud has none to find. */
export const allFound = (records: DnsRecord[]): boolean =>
  records.every(({ status }) => status === 'found');

/** Whether the node's certificate can renew: that takes its record, and its hostname. */
export const certificateRenews = (node: Node): boolean =>
  node.state !== 'retired' &&
  node.hostnameState !== 'moved' &&
  node.records.every(
    ({ purpose, status }) => purpose !== 'certificate' || status === 'found',
  );

const PURPOSES: string[] = ['ownership', 'traffic', 'certificate'];

const Copyable = ({ value, label }: { value: string; label: string }) => (
  <span className="flex items-start gap-2">
    <BreakableText text={value} className="font-mono text-code" />
    <CopyButton value={value} ariaLabel={label} className="shrink-0" />
  </span>
);

// What a node that was running can lose with its records, as message keys.
const GONE = {
  records: ['records.moved.title', 'records.moved.body', 'records.moved.loses'],
  // DIMO is about to give the hostname up, for the traffic record alone.
  traffic: [
    'records.moved.trafficTitle',
    'records.moved.loses',
    'records.moved.trafficFix',
  ],
  // DIMO gave the hostname up, and takes only a new ownership value.
  hostname: ['records.moved.title', 'records.moved.lost', 'records.moved.lostFix'],
  // Another node has it since: nothing in the records helps.
  elsewhere: [
    'records.elsewhere.title',
    'records.elsewhere.body',
    'records.elsewhere.fix',
  ],
} as const;

/** The records of a node that was running are gone: what that costs, and the way out. */
export const RecordsGone: FC<
  PropsWithChildren<{ hostname: string; lost?: keyof typeof GONE }>
> = ({ hostname, lost = 'records', children }) => {
  const t = useTranslations('nodes');
  const [title, what, then] = GONE[lost];
  return (
    <Notice title={<WithName text={t(title, { hostname })} name={hostname} />}>
      <p className="text-body-sm text-fg">{t(what)}</p>
      <p className="text-body-sm text-fg">{t(then)}</p>
      {children}
    </Notice>
  );
};

export const RecordsTable: FC<Props> = ({
  records,
  hostname,
  hostnameState,
  checkedAt,
  onCheckNow,
  checking = false,
  checkDisabled = false,
  compact = false,
  id,
  actions,
  intro,
  children,
}) => {
  const t = useTranslations('nodes');
  const { relativeTime } = useFreshnessText();
  const nodeMessage = useNodeMessage();

  const purpose = (record: DnsRecord, length: 'purpose' | 'short') =>
    PURPOSES.includes(record.purpose)
      ? t(`records.${length}.${record.purpose}`)
      : record.purpose;
  const status = (record: DnsRecord) => (
    <span className="flex flex-col gap-1">
      <RecordStatusChip state={record.status} />
      {record.message && (
        <span className="break-normal text-label font-normal text-muted">
          {nodeMessage(record.message)?.text}
        </span>
      )}
    </span>
  );
  const value = (record: DnsRecord) => (
    <Copyable
      value={record.value}
      label={t('records.copyValue', { type: record.type })}
    />
  );

  const typeText = (record: DnsRecord) => (
    <span className="break-normal text-label text-fg">{record.type}</span>
  );
  const type: IColumn = {
    name: 'type',
    label: t('records.columns.type'),
    className: 'pr-4',
    render: typeText,
  };
  const statusColumn: IColumn = {
    name: 'status',
    label: t('records.columns.status'),
    render: status,
  };
  const columns: IColumn[] = compact
    ? [
        {
          name: 'purpose',
          label: t('records.columns.record'),
          className: 'pr-4',
          render: (record: DnsRecord) => (
            <span className="break-normal">{purpose(record, 'short')}</span>
          ),
        },
        type,
        statusColumn,
      ]
    : [
        // All in one column where the card is narrow, whatever the window: the
        // names and values need the width.
        { ...type, className: 'hidden pr-4 @2xl:table-cell' },
        {
          name: 'name',
          label: t('records.columns.name'),
          className: 'pr-4',
          render: (record: DnsRecord) => (
            <span className="flex flex-col gap-1">
              <span className="flex items-start justify-between gap-2 @2xl:hidden">
                {typeText(record)}
                {status(record)}
              </span>
              <Copyable
                value={record.name}
                label={t('records.copyName', { type: record.type })}
              />
              <span className="break-normal text-label font-normal text-muted">
                {purpose(record, 'purpose')}
              </span>
              <span className="mt-1 @2xl:hidden">{value(record)}</span>
            </span>
          ),
        },
        {
          name: 'value',
          label: t('records.columns.value'),
          className: 'hidden pr-4 @2xl:table-cell',
          render: value,
        },
        { ...statusColumn, className: 'hidden @2xl:table-cell' },
      ];

  return (
    <>
      {hostnameState === 'moved' && <RecordsGone hostname={hostname} />}
      <NodeSection
        id={id}
        title={<WithName text={t('records.title', { hostname })} name={hostname} />}
        actions={
          <>
            <span className="text-label text-muted">
              {checkedAt
                ? t('records.checked', { time: relativeTime(checkedAt) })
                : t('records.notChecked')}
            </span>
            {onCheckNow && (
              <Button
                variant="secondary"
                onClick={onCheckNow}
                loading={checking}
                disabled={checkDisabled}
              >
                {t('records.checkNow')}
              </Button>
            )}
            {actions}
          </>
        }
      >
        {intro}
        <div className="@container -mx-4 -my-4 overflow-x-auto">
          <Table columns={columns} data={records} />
        </div>
        {children}
      </NodeSection>
    </>
  );
};
