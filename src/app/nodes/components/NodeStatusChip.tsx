'use client';

import React, { type FC } from 'react';
import { useTranslations } from 'next-intl';
import { StatusChip, type StatusTone } from '@/components/StatusChip/StatusChip';
import type { HostnameState, NodeState, RecordStatus } from '@/types/node';

export const STATE_TONE: Record<NodeState, StatusTone> = {
  'running': 'live',
  'deploying': 'on',
  'destroying': 'on',
  'pending-records': 'pending',
  'pending-connect': 'pending',
  'needs-connection-update': 'pending',
  'disconnected': 'off',
  'retired': 'off',
  'failed': 'error',
};

export const HOSTNAME_TONE: Record<HostnameState, StatusTone> = {
  pending: 'pending',
  active: 'on',
  moved: 'error',
  retired: 'off',
};

export const RECORD_TONE: Record<RecordStatus, StatusTone> = {
  found: 'on',
  missing: 'pending',
  mismatch: 'error',
};

// A value this build doesn't know yet still gets a label: itself.
const chipFor = (tones: Record<string, StatusTone>, labels: string) => {
  const Chip: FC<{ state: string }> = ({ state }) => {
    const t = useTranslations('nodes');
    return Object.hasOwn(tones, state) ? (
      <StatusChip tone={tones[state]}>{t(`${labels}.${state}`)}</StatusChip>
    ) : (
      <StatusChip tone="off">{state.charAt(0).toUpperCase() + state.slice(1)}</StatusChip>
    );
  };
  return Chip;
};

export const NodeStatusChip = chipFor(STATE_TONE, 'state');
export const HostnameChip = chipFor(HOSTNAME_TONE, 'hostnameState');
export const RecordStatusChip = chipFor(RECORD_TONE, 'recordStatus');
