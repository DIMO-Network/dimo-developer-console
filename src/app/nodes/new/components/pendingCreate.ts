import type { QueryClient } from '@tanstack/react-query';
import { EVEN_OFFLINE, fetchNodes, nodeKeys } from '@/hooks/queries/useNodes';
import { PENDING_NODE_KEY as KEY } from '@/utils/consoleSession';

// A create this tab sent and has no answer to yet. It outlives a reload, so
// the form can find out what became of it before it sends another one: an
// owner who picks a second name after a lost answer would get two nodes.

export interface PendingCreate {
  nodeId: string;
  // From then on node-control has finished it or given up.
  settledAt: number;
}

// node-control answers within 60 seconds or not at all.
const LONGEST_CREATE_MS = 65_000;
// After a failure it has nothing left to do but finish what it was at.
const AFTER_FAILURE_MS = 15_000;
// How much longer to ask when the list itself doesn't load.
const PATIENCE_MS = 15_000;
const ASK_EVERY_MS = 2_000;

export const readPending = (): PendingCreate | null => {
  try {
    const pending = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    return typeof pending?.nodeId === 'string' && Number.isFinite(pending.settledAt)
      ? pending
      : null;
  } catch {
    return null;
  }
};

const store = (pending: PendingCreate): PendingCreate => {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(pending));
  } catch {
    // Without storage only a reload in the middle goes unnoticed.
  }
  return pending;
};

export const rememberSent = (nodeId: string): PendingCreate =>
  store({ nodeId, settledAt: Date.now() + LONGEST_CREATE_MS });

export const rememberFailed = (sent: PendingCreate): PendingCreate =>
  store({
    ...sent,
    settledAt: Math.min(sent.settledAt, Date.now() + AFTER_FAILURE_MS),
  });

export const forgetPending = () => {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // See store.
  }
};

/** The owner's nodes as they are now, or null when they don't load. */
export const currentNodes = (client: QueryClient) =>
  client
    .fetchQuery({
      ...EVEN_OFFLINE,
      queryKey: nodeKeys.list,
      queryFn: fetchNodes,
      staleTime: 0,
      retry: false,
    })
    .catch(() => null);

/** Whether the node was made: asks for the owner's nodes until that is certain. */
export const settleCreate = async (
  client: QueryClient,
  { nodeId, settledAt }: PendingCreate,
  signal: AbortSignal,
): Promise<'created' | 'absent' | 'unknown'> => {
  while (!signal.aborted) {
    const askedAt = Date.now();
    const nodes = await currentNodes(client);
    if (nodes?.some(({ id }) => id === nodeId)) return 'created';
    if (nodes && askedAt >= settledAt) return 'absent';
    if (!nodes && askedAt >= settledAt + PATIENCE_MS) return 'unknown';
    await new Promise((resolve) => setTimeout(resolve, ASK_EVERY_MS));
  }
  return 'unknown';
};
