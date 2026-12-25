import { useEffect } from 'react';
import {
  queryOptions,
  skipToken,
  useQueries,
  useQuery,
  type Query,
} from '@tanstack/react-query';
import { useSessionCheck } from '@/hooks/useSessionCheck';
import type { Node, ReconnectResult, Run, RunWithEvents } from '@/types/node';
import { NODES_ENABLED } from '@/utils/featureFlags';
import { activeRun, backoffMs, nodePollMs, runPollMs } from '@/utils/nodePolling';
import { asNodeError, nodeRequest } from '@/utils/nodeRequest';

export const nodeKeys = {
  access: ['nodes-access'] as const,
  list: ['nodes'] as const,
  node: (id: string) => ['node', id] as const,
  runs: (id: string) => ['node-runs', id] as const,
  run: (id: string, runId: string) => ['node-run', id, runId] as const,
  connect: (id: string) => ['node-connect', id] as const,
};

const nodePath = (id: string) => `/api/nodes/${encodeURIComponent(id)}`;

// Asked for offline too: a request that waits for a connection never fails, and
// the page would show old data without a word.
export const EVEN_OFFLINE = { networkMode: 'always', refetchOnReconnect: true } as const;

const useReportSession = (error: Error | null) => {
  const checkSession = useSessionCheck();
  useEffect(() => {
    if (error) checkSession(error);
  }, [error, checkSession]);
};

// How many times each query had failed when it last worked: what it failed
// since then is in a row.
const failedBefore = new WeakMap<object, number>();

const SIGNED_OUT_MS = 60_000;

/**
 * A refetchInterval at the pace for the data, slower after each failure in a
 * row and back at once when it works. A node that isn't there ends it. A 401 only
 * slows it down: it can come while the session is fine, and the page says that it
 * keeps trying. One that really ended has the sign-in dialog above the page.
 */
const polling =
  <T>(paceOf: (data: T | undefined, failed: boolean) => number | false) =>
  (query: Query<T, Error>): number | false => {
    const { data, error, errorUpdateCount, status } = query.state;
    if (status === 'success') failedBefore.set(query, errorUpdateCount);
    const failedWith = error && asNodeError(error).status;
    if (failedWith === 404) return false;
    const failures = errorUpdateCount - (failedBefore.get(query) ?? 0);
    const ms = paceOf(data, failures > 0);
    return ms && (failedWith === 401 ? SIGNED_OUT_MS : backoffMs(ms, failures));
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
    ...EVEN_OFFLINE,
    queryKey: nodeKeys.access,
    queryFn: () => nodeRequest<{ allowed: boolean; hasNodes: boolean }>('/api/me/nodes'),
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    // An outage clears up by itself.
    refetchInterval: polling((data, failed) => failed && 30_000),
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

export const fetchNodes = () => nodeRequest<Node[]>('/api/nodes');

export const useNodes = () => {
  const query = useQuery({
    ...EVEN_OFFLINE,
    queryKey: nodeKeys.list,
    queryFn: fetchNodes,
    refetchInterval: polling(() => 60_000),
  });
  useReportSession(query.error);
  return query;
};

export const useNode = (id: string) => {
  const query = useQuery({
    ...EVEN_OFFLINE,
    queryKey: nodeKeys.node(id),
    queryFn: () => nodeRequest<Node>(nodePath(id)),
    refetchInterval: polling<Node>((node) => nodePollMs(node?.state)),
    refetchOnWindowFocus: true,
  });
  useReportSession(query.error);
  return query;
};

const RUNS_POLL_MS = 5_000;

/** Every 5 seconds while something runs; a page showing a settled node passes its own pace. */
export const useNodeRuns = (
  id: string,
  {
    enabled = true,
    pollMs = RUNS_POLL_MS,
  }: { enabled?: boolean; pollMs?: number | false } = {},
) =>
  useQuery({
    ...EVEN_OFFLINE,
    queryKey: nodeKeys.runs(id),
    queryFn: () => nodeRequest<Run[]>(`${nodePath(id)}/runs`),
    enabled,
    refetchInterval: polling<Run[]>((runs) => (activeRun(runs) ? RUNS_POLL_MS : pollMs)),
  });

const runQuery = (id: string, runId: string | undefined) =>
  queryOptions({
    ...EVEN_OFFLINE,
    queryKey: nodeKeys.run(id, runId ?? ''),
    queryFn: runId
      ? () => nodeRequest<RunWithEvents>(`${nodePath(id)}/runs/${runId}`)
      : skipToken,
    refetchInterval: polling<RunWithEvents>(runPollMs),
  });

export const useNodeRun = (id: string, runId: string | undefined) =>
  useQuery(runQuery(id, runId));

/** The creates among a node's runs with their events, as they load. */
export const useNodeCreates = (id: string, runs: Run[] = []): RunWithEvents[] =>
  useQueries({
    queries: runs
      .filter(({ command }) => command === 'create')
      .map(({ runId }) => runQuery(id, runId)),
  }).flatMap(({ data }) => data ?? []);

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

/** Nothing loaded and it failed at least once, also while it is asked for again. */
export const neverLoaded = (query: { data: unknown; errorUpdateCount: number }) =>
  query.data === undefined && query.errorUpdateCount > 0;

/** Whether the page shows old data because the last refresh failed, and from when. */
export const useStaleNote = (query: {
  isRefetchError: boolean;
  data: unknown;
  dataUpdatedAt: number;
}): { show: boolean; at: number } => ({
  show: query.isRefetchError && query.data !== undefined,
  at: query.dataUpdatedAt,
});
