'use client';

import React, { type FC } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { NodeBreadcrumbs } from '@/app/nodes/components/NodeBreadcrumbs';
import { useNodeErrorText } from '@/app/nodes/components/nodeErrorText';
import { NodeStatusChip } from '@/app/nodes/components/NodeStatusChip';
import { StaleNote } from '@/app/nodes/components/StaleNote';
import { Button } from '@/components/Button';
import { Loader } from '@/components/Loader';
import { useNode, useStaleNote } from '@/hooks/queries/useNodes';
import type { Node } from '@/types/node';
import { asNodeError } from '@/utils/nodeRequest';
import { ConnectStep } from './ConnectStep';
import { DeployProgress } from './DeployProgress';
import { RecordsStep } from './RecordsStep';

/** One node: its state decides which screen this is, and the page follows it by itself. */
export const NodeView: FC<{ id: string }> = ({ id }) => {
  const query = useNode(id);
  const stale = useStaleNote(query);
  if (query.data) {
    return (
      <div className="flex flex-col gap-4">
        {stale.show && <StaleNote at={stale.at} />}
        <div>
          <NodeScreen node={query.data} />
        </div>
      </div>
    );
  }
  return query.error ? (
    <LoadError error={query.error} onRetry={() => void query.refetch()} />
  ) : (
    <Loader isLoading />
  );
};

const NodeScreen: FC<{ node: Node }> = ({ node }) => {
  switch (node.state) {
    case 'pending-records':
      return <RecordsStep node={node} />;
    case 'pending-connect':
      return node.mode === 'byo' ? (
        <ConnectStep node={node} mode="connect" />
      ) : (
        <DeployProgress node={node} />
      );
    case 'deploying':
    case 'destroying':
      return <DeployProgress node={node} />;
  }
  return (
    <>
      <NodeBreadcrumbs trail={[{ label: node.id }]} />
      <NodeStatusChip state={node.state} />
    </>
  );
};

const LoadError: FC<{ error: Error; onRetry: () => void }> = ({ error, onRetry }) => {
  const t = useTranslations('nodes');
  const tCommon = useTranslations('common');
  const errorText = useNodeErrorText();
  const notFound = asNodeError(error).status === 404;
  return (
    <div className="flex w-full flex-col items-center justify-center gap-4 rounded-card bg-card p-10 text-center">
      <p className="text-card-title text-ink">{errorText(error)}</p>
      {notFound ? (
        <Link
          href="/nodes"
          className="text-body-sm text-ink underline underline-offset-2"
        >
          {t('unavailable.backToNodes')}
        </Link>
      ) : (
        <Button variant="secondary" onClick={onRetry}>
          {tCommon('actions.retry')}
        </Button>
      )}
    </div>
  );
};
