import React from 'react';
import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

jest.mock('@/hooks/useGlobalAccount', () => ({ useGlobalAccount: jest.fn() }));
jest.mock('@/utils/featureFlags', () => ({ NODES_ENABLED: false, NODES_ZONE: '' }));

import { useNodesAccess } from '@/hooks/queries/useNodes';

// The menu calls this on every page, for every user.
it('asks nothing while the Nodes flag is off', async () => {
  const originalFetch = global.fetch;
  const fetchMock = jest.fn();
  global.fetch = fetchMock;
  try {
    const client = new QueryClient();
    const { result } = renderHook(() => useNodesAccess(), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(result.current).toEqual({ allowed: false, hasNodes: false, isLoading: false });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(client.getQueryCache().getAll()).toEqual([]);
  } finally {
    global.fetch = originalFetch;
  }
});
