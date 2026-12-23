'use client';

import React, { type FC, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/Button';
import { CopyButton } from '@/components/CopyButton';
import { Table } from '@/components/Table';
import type { IColumn } from '@/components/Table/Column';
import { useFreshnessText } from '@/hooks/useFreshnessText';
import type { DnsRecord, HostnameState } from '@/types/node';
import { RecordStatusChip } from './NodeStatusChip';
import { NodeSection, Notice } from './ui';

interface Props {
  records: DnsRecord[];
  hostname: string;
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

const PURPOSES: string[] = ['ownership', 'traffic', 'certificate'];

const Copyable = ({ value, label }: { value: string; label: string }) => (
  <span className="flex items-start gap-2">
    <span className="min-w-0 break-all font-mono text-code">{value}</span>
    <CopyButton value={value} ariaLabel={label} className="shrink-0" />
  </span>
);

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

  const purpose = (record: DnsRecord, length: 'purpose' | 'short') =>
    PURPOSES.includes(record.purpose)
      ? t(`records.${length}.${record.purpose}`)
      : record.purpose;
  const status = (record: DnsRecord) => (
    <span className="flex flex-col gap-1">
      <RecordStatusChip state={record.status} />
      {record.message && (
        <span className="break-normal text-label font-normal text-muted">
          {record.message}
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
          render: (record: DnsRecord) => (
            <span className="break-normal">{purpose(record, 'short')}</span>
          ),
        },
        type,
        statusColumn,
      ]
    : [
        // Over the name on a phone, where the names and values need the width.
        { ...type, className: 'hidden pr-4 md:table-cell' },
        {
          name: 'name',
          label: t('records.columns.name'),
          className: 'pr-4',
          render: (record: DnsRecord) => (
            <span className="flex flex-col gap-1">
              <span className="md:hidden">{typeText(record)}</span>
              <Copyable
                value={record.name}
                label={t('records.copyName', { type: record.type })}
              />
              <span className="break-normal text-label font-normal text-muted">
                {purpose(record, 'purpose')}
              </span>
              <span className="mt-1 md:hidden">{value(record)}</span>
            </span>
          ),
        },
        {
          name: 'value',
          label: t('records.columns.value'),
          className: 'hidden pr-4 md:table-cell',
          render: value,
        },
        statusColumn,
      ];

  return (
    <>
      {hostnameState === 'moved' && (
        <Notice title={t('records.moved.title', { hostname })}>
          <p className="text-body-sm text-muted">{t('records.moved.body')}</p>
        </Notice>
      )}
      <NodeSection
        id={id}
        title={t('records.title', { hostname })}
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
        <div className="-mx-4 -my-4">
          <Table columns={columns} data={records} />
        </div>
        {children}
      </NodeSection>
    </>
  );
};
