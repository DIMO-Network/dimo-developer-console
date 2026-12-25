import React, { type ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const validateCurrentSession = jest.fn(async () => null);
jest.mock('@/hooks/useGlobalAccount', () => ({
  useGlobalAccount: () => ({ validateCurrentSession }),
}));

jest.mock('@/utils/featureFlags', () => ({ NODES_ENABLED: true, NODES_ZONE: '' }));

import {
  useConnectInfo,
  useNode,
  useNodeRun,
  useNodeRuns,
  useNodes,
  useNodesAccess,
  useStaleNote,
} from '@/hooks/queries/useNodes';
import { useCreateNode, useNodeJob, useRetireNode } from '@/hooks/useNodeActions';
import type { CreateNodeInput } from '@/types/node';

const reply = (status: number, body: unknown) =>
  ({ ok: status < 400, status, json: async () => body }) as Response;
const fetchMock = jest.fn();
const originalFetch = global.fetch;

const setup = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
};
const advance = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  jest.useFakeTimers();
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
});
afterEach(() => {
  jest.useRealTimers();
  global.fetch = originalFetch;
});

describe('useNodesAccess', () => {
  it('asks once while it holds, and again by itself after a failure', async () => {
    fetchMock.mockResolvedValueOnce(reply(502, { allowed: false, hasNodes: false }));
    fetchMock.mockResolvedValue(reply(200, { allowed: true, hasNodes: false }));
    const { result } = renderHook(() => useNodesAccess(), { wrapper: setup().wrapper });
    await advance(10);
    expect(result.current).toMatchObject({ allowed: false, isError: true });
    await advance(30_010);
    expect(result.current).toMatchObject({ allowed: true, isError: false });
    await advance(5 * 60_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('useNode', () => {
  it('polls a deploying node every 5 seconds', async () => {
    fetchMock.mockResolvedValue(reply(200, { state: 'deploying' }));
    renderHook(() => useNode('acme-fleet'), { wrapper: setup().wrapper });
    await advance(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/nodes/acme-fleet', expect.anything());
    await advance(5000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('stops polling a retired node', async () => {
    fetchMock.mockResolvedValue(reply(200, { state: 'retired' }));
    renderHook(() => useNode('acme-fleet'), { wrapper: setup().wrapper });
    await advance(10 * 60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps the last node, reports stale and keeps polling after a failed refetch', async () => {
    fetchMock.mockResolvedValueOnce(reply(200, { state: 'deploying' }));
    fetchMock.mockResolvedValue(reply(502, { code: 'unreachable' }));
    const { result } = renderHook(
      () => {
        const query = useNode('acme-fleet');
        return { query, stale: useStaleNote(query) };
      },
      { wrapper: setup().wrapper },
    );
    await advance(0);
    const loadedAt = result.current.query.dataUpdatedAt;
    expect(result.current.stale.show).toBe(false);
    await advance(5010);
    expect(result.current.query.data?.state).toBe('deploying');
    expect(result.current.stale).toEqual({ show: true, at: loadedAt });
    await advance(5000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe('a refresh that fails', () => {
  // When each request went out, in ms since the start.
  const askedAt = async (
    hook: () => unknown,
    answer: (n: number) => Response,
    ms: number,
  ) => {
    const start = Date.now();
    const times: number[] = [];
    fetchMock.mockImplementation(async () => {
      times.push(Math.round((Date.now() - start) / 1000));
      return answer(times.length);
    });
    const { unmount } = renderHook(hook, { wrapper: setup().wrapper });
    await advance(ms);
    unmount();
    return times;
  };

  it('is tried again ever more slowly, and at full pace once it works', async () => {
    const times = await askedAt(
      () => useNodeRun('acme-fleet', 'r1'),
      (n) => (n < 6 ? reply(502, {}) : reply(200, { state: 'running', events: [] })),
      100_000,
    );
    // 3 s twice, doubling, then every 3 s again.
    expect(times.slice(0, 8)).toEqual([0, 3, 9, 21, 45, 93, 96, 99]);
  });

  it('settles at once a minute at most', async () => {
    const times = await askedAt(
      () => useNode('acme-fleet'),
      (n) => (n === 1 ? reply(200, { state: 'deploying' }) : reply(502, {})),
      10 * 60_000,
    );
    const gaps = times.slice(1).map((at, i) => at - times[i]);
    expect(gaps.slice(0, 5)).toEqual([5, 5, 10, 20, 40]);
    expect(new Set(gaps.slice(5))).toEqual(new Set([60]));
  });

  const HOOKS = [
    () => useNode('acme-fleet'),
    () => useNodes(),
    () => useNodeRuns('acme-fleet'),
    () => useNodeRun('acme-fleet', 'r1'),
    () => useNodesAccess(),
  ];

  it("ends when the node isn't there", async () => {
    for (const hook of HOOKS) {
      expect(await askedAt(hook, () => reply(404, {}), 5 * 60_000)).toEqual([0]);
    }
  });

  // One can come while the session is fine; one that ended has a dialog above the page.
  it('goes on once a minute after a 401, and at full pace once it works', async () => {
    for (const hook of HOOKS) {
      expect(await askedAt(hook, () => reply(401, {}), 200_000)).toEqual([
        0, 60, 120, 180,
      ]);
    }
    const times = await askedAt(
      () => useNode('acme-fleet'),
      (n) => (n === 2 ? reply(401, {}) : reply(200, { state: 'deploying' })),
      76_000,
    );
    expect(times).toEqual([0, 5, 65, 70, 75]);
  });

  it('an unanswered request ends by itself', async () => {
    fetchMock.mockImplementation(
      (_path: string, { signal }: RequestInit) =>
        new Promise((_, reject) =>
          signal!.addEventListener('abort', () => reject(new Error('aborted'))),
        ),
    );
    const { result } = renderHook(() => useNode('acme-fleet'), {
      wrapper: setup().wrapper,
    });
    await advance(29_000);
    expect(result.current.isPending).toBe(true);
    await advance(1_010);
    expect(result.current.isError).toBe(true);
  });
});

describe('node actions', () => {
  it('useCreateNode seeds node-connect, and the link outlives the page', async () => {
    const { client, wrapper } = setup();
    const connect = { awsQuickCreateURL: 'https://console.aws.amazon.com/x' };
    fetchMock.mockResolvedValue(
      reply(201, { nodeId: 'acme-fleet', enrollmentToken: 't', records: [], connect }),
    );
    const { result } = renderHook(() => useCreateNode(), { wrapper });
    await act(() => result.current.mutateAsync({} as CreateNodeInput));
    expect(client.getQueryData(['node-connect', 'acme-fleet'])).toEqual({
      enrollmentToken: 't',
      connect,
    });
    // An hour of DNS changes later.
    await advance(60 * 60_000);
    const info = renderHook(() => useConnectInfo('acme-fleet'), { wrapper });
    expect(info.result.current?.connect).toEqual(connect);
    // The token in it lasts 24 hours.
    info.unmount();
    await advance(23 * 60 * 60_000);
    expect(
      renderHook(() => useConnectInfo('acme-fleet'), { wrapper }).result.current,
    ).toBeUndefined();
  });

  it('useRetireNode invalidates nodes-access', async () => {
    const { client, wrapper } = setup();
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    fetchMock.mockResolvedValue(reply(200, {}));
    const { result } = renderHook(() => useRetireNode('acme-fleet'), { wrapper });
    await act(() => result.current.mutateAsync());
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/nodes/acme-fleet/retire',
      expect.objectContaining({
        method: 'POST',
        body: '{}',
        headers: { 'content-type': 'application/json' },
      }),
    );
    for (const queryKey of [['nodes-access'], ['nodes'], ['node', 'acme-fleet']]) {
      expect(invalidate).toHaveBeenCalledWith({ queryKey });
    }
  });

  it('a 401 from the proxy opens the session check once, a 409 never', async () => {
    // Clear of the checks the tests above asked for.
    jest.setSystemTime(Date.now() + 86_400_000);
    const { result } = renderHook(() => useNodeJob('acme-fleet'), {
      wrapper: setup().wrapper,
    });
    const attempt = () =>
      act(() => result.current.mutateAsync({ command: 'verify' }).catch((e) => e));

    fetchMock.mockResolvedValue(reply(409, { code: 'wrong-state', message: 'busy' }));
    expect(await attempt()).toMatchObject({
      code: 'wrong-state',
      status: 409,
      upstreamMessage: 'busy',
    });
    expect(validateCurrentSession).not.toHaveBeenCalled();

    fetchMock.mockResolvedValue(
      reply(401, {
        error: 'Your session has expired',
        code: 'SESSION_EXPIRED',
        message: 'Unauthorized Access',
      }),
    );
    expect(await attempt()).toMatchObject({ code: 'SESSION_EXPIRED', status: 401 });
    await advance(10_000);
    await attempt();
    expect(validateCurrentSession).toHaveBeenCalledTimes(1);
    await advance(30_000);
    await attempt();
    expect(validateCurrentSession).toHaveBeenCalledTimes(2);
  });
});
