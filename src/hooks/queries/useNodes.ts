import { useEffect } from 'react';
import { skipToken, useQuery } from '@tanstack/react-query';
import { useSessionCheck } from '@/hooks/useSessionCheck';
import type { Node, ReconnectResult, Run, RunWithEvents } from '@/types/node';
import { NODES_ENABLED } from '@/utils/featureFlags';
import { nodePollMs, runPollMs } from '@/utils/nodePolling';
import { nodeRequest } from '@/utils/nodeRequest';

export const nodeKeys = {
  access: ['nodes-access'] as const,
  list: ['nodes'] as const,
  node: (id: string) => ['node', id] as const,
  runs: (id: string) => ['node-runs', id] as const,
  run: (id: string, runId: string) => ['node-run', id, runId] as const,
  connect: (id: string) => ['node-connect', id] as const,
};

const nodePath = (id: string) => `/api/nodes/${encodeURIComponent(id)}`;

const useReportSession = (error: Error | null) => {
  const checkSession = useSessionCheck();
  useEffect(() => {
    if (error) checkSession(error);
  }, [error, checkSession]);
};

interface NodesAccess {
  allowed: boolean;
  hasNodes: boolean;
  isLoading: boolean;
  // The answer isn't known: node-control or the session check failed.
  isError?: boolean;
}

const NO_ACCESS: NodesAccess = { allowed: false, hasNodes: false, isLoading: false };

const useNodesAccessQuery = (): NodesAccess => {
  const { data, isLoading, isLoadingError, error } = useQuery({
    queryKey: nodeKeys.access,
    queryFn: () => nodeRequest<{ allowed: boolean; hasNodes: boolean }>('/api/me/nodes'),
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    // An outage, or a session renewed in the dialog, clears up by itself.
    refetchInterval: ({ state }) => state.status === 'error' && 30_000,
  });
  useReportSession(error);
  return {
    allowed: data?.allowed ?? false,
    hasNodes: data?.hasNodes ?? false,
    isLoading,
    isError: isLoadingError,
  };
};

/**
 * Whether the account may deploy a node, and whether it already has one. The
 * flag is fixed at build time, so the menu runs no query at all without it.
 */
export const useNodesAccess: () => NodesAccess = NODES_ENABLED
  ? useNodesAccessQuery
  : () => NO_ACCESS;

export const useNodes = () => {
  const query = useQuery({
    queryKey: nodeKeys.list,
    queryFn: () => nodeRequest<Node[]>('/api/nodes'),
    refetchInterval: 60_000,
  });
  useReportSession(query.error);
  return query;
};

export const useNode = (id: string) => {
  const query = useQuery({
    queryKey: nodeKeys.node(id),
    queryFn: () => nodeRequest<Node>(nodePath(id)),
    refetchInterval: ({ state }) => nodePollMs(state.data?.state),
    refetchOnWindowFocus: true,
  });
  useReportSession(query.error);
  return query;
};

/** pollMs: 5 seconds while something runs; a page showing a settled node passes its own pace. */
export const useNodeRuns = (
  id: string,
  { enabled = true, pollMs = 5_000 }: { enabled?: boolean; pollMs?: number | false } = {},
) =>
  useQuery({
    queryKey: nodeKeys.runs(id),
    queryFn: () => nodeRequest<Run[]>(`${nodePath(id)}/runs`),
    enabled,
    refetchInterval: enabled && pollMs,
  });

export const useNodeRun = (id: string, runId: string | undefined) =>
  useQuery({
    queryKey: nodeKeys.run(id, runId ?? ''),
    queryFn: runId
      ? () => nodeRequest<RunWithEvents>(`${nodePath(id)}/runs/${runId}`)
      : skipToken,
    refetchInterval: ({ state }) => runPollMs(state.data),
  });

// node-control's enrollment tokens last this long, and the links carry them.
export const CONNECT_LINK_MS = 24 * 60 * 60_000;

/**
 * The connection links this browser was given for a node, or undefined. Never
 * fetched: asking for new ones cancels the last, so that is always a click.
 */
export const useConnectInfo = (id: string): ReconnectResult | undefined => {
  const { data, dataUpdatedAt } = useQuery<ReconnectResult>({
    queryKey: nodeKeys.connect(id),
    queryFn: skipToken,
    gcTime: CONNECT_LINK_MS,
  });
  return data && Date.now() - dataUpdatedAt < CONNECT_LINK_MS ? data : undefined;
};

/** Whether the page shows old data because the last refresh failed, and from when. */
export const useStaleNote = (query: {
  isRefetchError: boolean;
  data: unknown;
  dataUpdatedAt: number;
}): { show: boolean; at: number } => ({
  show: query.isRefetchError && query.data !== undefined,
  at: query.dataUpdatedAt,
});
