import {
  useMutation,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { CONNECT_LINK_MS, nodeKeys } from '@/hooks/queries/useNodes';
import { useSessionCheck } from '@/hooks/useSessionCheck';
import type {
  CreateNodeInput,
  CreateNodeResult,
  JobCommand,
  MaintenanceWindow,
  ReconnectResult,
} from '@/types/node';
import { nodeRequest, type NodeActionError } from '@/utils/nodeRequest';

// The links outlive the page that got them: DNS records can take an hour, and
// asking for new ones would cancel these.
const keepConnectInfo = (client: QueryClient, id: string, info: ReconnectResult) => {
  client.setQueryDefaults(nodeKeys.connect(id), { gcTime: CONNECT_LINK_MS });
  client.setQueryData(nodeKeys.connect(id), info);
};

const useNodeMutation = <TInput, TResult>(
  send: (input: TInput) => Promise<TResult>,
  {
    invalidates,
    onSuccess,
    untilFresh = false,
  }: {
    invalidates: (input: TInput) => QueryKey[];
    onSuccess?: (client: QueryClient, result: TResult) => void;
    // Stay pending until the page has the new data, so a control doesn't show
    // its old value, or take a second click, in between.
    untilFresh?: boolean;
  },
) => {
  const client = useQueryClient();
  const checkSession = useSessionCheck();
  return useMutation<TResult, NodeActionError, TInput>({
    mutationFn: send,
    // Otherwise a write made offline waits, and is sent once there is a connection
    // again: a delete, say, that the owner has long given up on.
    networkMode: 'always',
    onSuccess: async (result, input) => {
      onSuccess?.(client, result);
      const refreshed = Promise.all(
        invalidates(input).map((queryKey) => client.invalidateQueries({ queryKey })),
      );
      if (untilFresh) await refreshed;
    },
    onError: checkSession,
  });
};

const post = <T>(id: string, action: string, body: unknown = {}) =>
  nodeRequest<T>(`/api/nodes/${encodeURIComponent(id)}/${action}`, 'POST', body);

// Longer than the console's server waits for node-control, so its answer comes first.
export const CREATE_TIMEOUT_MS = 55_000;

export const useCreateNode = () =>
  useNodeMutation(
    (input: CreateNodeInput) =>
      nodeRequest<CreateNodeResult>('/api/nodes', 'POST', input, CREATE_TIMEOUT_MS),
    {
      invalidates: () => [nodeKeys.list],
      onSuccess: (client, { nodeId, enrollmentToken, connect }) =>
        keepConnectInfo(client, nodeId, { enrollmentToken, connect }),
    },
  );

export const useNodeJob = (id: string) =>
  useNodeMutation((input: { command: JobCommand }) => post<unknown>(id, 'jobs', input), {
    invalidates: () => [nodeKeys.node(id), nodeKeys.runs(id)],
    untilFresh: true,
  });

export interface NodeSettings {
  channel?: 'regular' | 'slow';
  maintenanceWindow?: MaintenanceWindow | null;
  notifyEmail?: string;
}

export const useUpdateNode = (id: string) =>
  useNodeMutation(
    (input: NodeSettings) =>
      nodeRequest<unknown>(`/api/nodes/${encodeURIComponent(id)}`, 'PATCH', input),
    { invalidates: () => [nodeKeys.node(id)], untilFresh: true },
  );

export const useRetireNode = (id: string) =>
  useNodeMutation<void, unknown>(() => post(id, 'retire'), {
    invalidates: () => [nodeKeys.node(id), nodeKeys.list, nodeKeys.access],
  });

export const useReconnect = (id: string) =>
  useNodeMutation<void, ReconnectResult>(() => post(id, 'connect'), {
    invalidates: () => [nodeKeys.node(id)],
    onSuccess: (client, result) => keepConnectInfo(client, id, result),
  });

export const useCheckRecords = (id: string) =>
  useNodeMutation<void, unknown>(() => post(id, 'records/check'), {
    invalidates: () => [nodeKeys.node(id)],
  });

export const useReplaceConnectLink = (id: string) =>
  useNodeMutation<void, unknown>(() => post(id, 'connect-code'), {
    invalidates: () => [nodeKeys.node(id)],
    untilFresh: true,
  });
