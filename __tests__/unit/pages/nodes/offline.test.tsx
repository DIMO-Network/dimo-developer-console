import React from 'react';
import { act, fireEvent, renderHook, screen, within } from '@testing-library/react';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
import { toast } from 'sonner';

import en from '../../../../messages/en/nodes.json';
import { NodeView } from '@/app/nodes/[id]/components/NodeView';
import { ByoSetup } from '@/app/nodes/new/byo/components/ByoSetup';
import {
  byoNode,
  mockApi,
  nodeRoutes,
  renderWithQuery,
} from '@/app/nodes/__fixtures__/nodes';
import * as actions from '@/hooks/useNodeActions';

// A write that waits for the connection is sent when the owner no longer
// expects it: React Query does that unless it is told not to.

const originalFetch = global.fetch;
const advance = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
let onLine: jest.SpyInstance;
const connection = (online: boolean) =>
  act(async () => {
    onLine.mockReturnValue(online);
    onlineManager.setOnline(online);
  });
const button = (name: string) => screen.getByRole('button', { name });

beforeEach(() => {
  jest.useFakeTimers();
  onLine = jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
});
afterEach(async () => {
  await connection(true);
  onLine.mockRestore();
  jest.useRealTimers();
  global.fetch = originalFetch;
});

const HOOKS = Object.entries(actions).filter(([name]) => name.startsWith('use')) as [
  string,
  (id: string) => { mutateAsync: (input: never) => Promise<unknown> },
][];

describe('without a connection', () => {
  it('knows every write there is', () =>
    expect(HOOKS.map(([name]) => name).sort()).toEqual([
      'useCheckRecords',
      'useCreateNode',
      'useNodeJob',
      'useReconnect',
      'useReplaceConnectLink',
      'useRetireNode',
      'useUpdateNode',
    ]));

  it.each(HOOKS)('%s fails at once, and is never sent later', async (_, useAction) => {
    const { writes } = mockApi({});
    const client = new QueryClient();
    const { result } = renderHook(() => useAction('acme-fleet'), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await connection(false);
    const failed = jest.fn();
    await act(async () => {
      result.current.mutateAsync({} as never).catch(failed);
    });
    await advance(100);
    expect(failed).toHaveBeenCalledWith(expect.objectContaining({ code: 'offline' }));
    await connection(true);
    await advance(120_000);
    expect(writes()).toEqual([]);
  });

  const open = async () => {
    const api = mockApi({
      ...nodeRoutes(byoNode()),
      'GET /api/me/nodes': { allowed: true, hasNodes: true },
    });
    renderWithQuery(<NodeView id="acme-fleet" />);
    await advance(100);
    return api;
  };

  it('a delete says so, and its dialog closes', async () => {
    const { writes } = await open();
    await connection(false);
    fireEvent.click(button('Delete node'));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete node' }));
    await advance(100);
    expect(within(dialog).getByRole('alert')).toHaveTextContent(en.errors.offline);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await connection(true);
    await advance(120_000);
    expect(writes()).toEqual([]);
  });

  it('so does a setting', async () => {
    await open();
    await connection(false);
    fireEvent.click(button('Slow'));
    await advance(100);
    expect(toast.error).toHaveBeenCalledWith(en.errors.offline);
  });

  it('a create says so, and asks for no node it never sent', async () => {
    const { writes, fetchMock } = mockApi({ 'GET /api/nodes': [] });
    renderWithQuery(<ByoSetup />);
    const type = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    type('Node name', 'acme-fleet');
    type('Hostname', 'nodes.acme.com');
    type('Email for node notices', 'ops@acme.com');
    await connection(false);
    fetchMock.mockClear();
    fireEvent.click(button('Next'));
    await advance(100);
    expect(screen.getByText(en.errors.offline)).toBeInTheDocument();
    expect(button('Next')).toBeEnabled();
    await advance(5_000);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(writes()).toEqual([]);
  });

  it('the page says that it is behind, and asks again as soon as it can', async () => {
    const { fetchMock } = await open();
    await connection(false);
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await advance(75_000);
    expect(screen.getByText(/^Couldn't refresh, showing data from/)).toBeInTheDocument();
    fetchMock.mockClear();
    await connection(true);
    await advance(100);
    expect(fetchMock).toHaveBeenCalledWith('/api/nodes/acme-fleet', expect.anything());
  });
});
