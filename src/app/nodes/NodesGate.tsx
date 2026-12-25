'use client';

import React, { type FC, type PropsWithChildren } from 'react';
import { Loader } from '@/components/Loader';
import { useNodesAccess } from '@/hooks/queries/useNodes';
import { NODES_ENABLED } from '@/utils/featureFlags';
import { NodesUnavailable } from './NodesUnavailable';

// What an account sees before any nodes page renders. node-control checks
// every call itself; this only decides what to show.
export const NodesGate: FC<PropsWithChildren> = ({ children }) => {
  const { allowed, hasNodes, isLoading, isError } = useNodesAccess();
  if (!NODES_ENABLED) return <NodesUnavailable />;
  if (isLoading) return <Loader isLoading />;
  // Not known is not a no: an owner must not read that nodes aren't available.
  if (isError) return <NodesUnavailable variant="error" />;
  return allowed || hasNodes ? <>{children}</> : <NodesUnavailable />;
};

// Inside NodesGate, so access is already known here.
export const NewNodeGate: FC<PropsWithChildren> = ({ children }) => {
  const { allowed } = useNodesAccess();
  return allowed ? <>{children}</> : <NodesUnavailable variant="create" />;
};
