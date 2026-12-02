import React, { useEffect, useState } from 'react';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  usePublishTemplate,
  useRecheckTemplate,
  useTemplate,
} from '@/hooks/queries/useTemplate';

const bundle = (kind: string) => ({
  template: null,
  vocabulary: {},
  entitlement: { kind },
});
const answer = (status: number, body: unknown) => ({
  ok: status < 400,
  status,
  json: async () => body,
});

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const wrapper = (queryClient: QueryClient) => {
  const Wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return Wrapper;
};

// The template page's sequence: a draft seeded from the data while it is null,
// and cleared once the re-check succeeds. The render the clear causes has to
// see the fresh bundle, or the draft re-seeds from the old one and keeps it.
const Page = () => {
  const { data } = useTemplate('t1');
  const recheck = useRecheckTemplate('t1');
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => {
    if (data && draft === null) setDraft(data.entitlement.kind);
  }, [data, draft]);
  return (
    <>
      <span data-testid="draft">{draft}</span>
      <button
        onClick={async () => {
          if (await recheck()) setDraft(null);
        }}
      >
        recheck
      </button>
    </>
  );
};

describe('useRecheckTemplate', () => {
  afterEach(() => jest.restoreAllMocks());

  it('re-seeds a cleared draft from the fresh bundle, not the old one', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(answer(200, bundle('license-required')))
      .mockResolvedValueOnce(answer(200, bundle('licensed'))) as never;
    render(<Page />, { wrapper: wrapper(client()) });
    await waitFor(() =>
      expect(screen.getByTestId('draft')).toHaveTextContent('license-required'),
    );

    await act(async () => {
      fireEvent.click(screen.getByText('recheck'));
    });

    await waitFor(() =>
      expect(screen.getByTestId('draft')).toHaveTextContent('licensed'),
    );
    expect(screen.getByTestId('draft')).not.toHaveTextContent('license-required');
  });

  it('leaves the page as it was when the check fails, never in an error state', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(answer(200, bundle('license-required')))
      .mockResolvedValueOnce(answer(503, { error: 'down' })) as never;
    const { result } = renderHook(
      () => ({ query: useTemplate('t1'), recheck: useRecheckTemplate('t1') }),
      { wrapper: wrapper(client()) },
    );
    await waitFor(() => expect(result.current.query.isSuccess).toBe(true));

    let ok = true;
    await act(async () => {
      ok = await result.current.recheck();
    });

    expect(ok).toBe(false);
    expect(result.current.query.error).toBeNull();
    expect(result.current.query.data?.entitlement.kind).toBe('license-required');
  });

  it('keeps the template a publish answered with, rather than reading it back', async () => {
    const queryClient = client();
    queryClient.setQueryData(['template', 't1'], bundle('licensed'));
    const stored = { id: 't1', version: 8 };
    global.fetch = jest
      .fn()
      .mockResolvedValue(answer(200, { template: stored })) as never;
    const { result } = renderHook(() => usePublishTemplate('t1'), {
      wrapper: wrapper(queryClient),
    });

    await act(async () => {
      await result.current.mutateAsync({ payload: {} as never, version: 7 });
    });

    const cached = queryClient.getQueryData<{ template: unknown; entitlement: unknown }>([
      'template',
      't1',
    ]);
    expect(cached?.template).toEqual(stored);
    // The rest of the bundle is untouched, and nothing was read back.
    expect(cached?.entitlement).toEqual({ kind: 'licensed' });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});
