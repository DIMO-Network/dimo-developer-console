import React from 'react';
import { fireEvent, render as rtlRender, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const useQuery = jest.fn();
jest.mock('@/hooks/useIdentityQuery', () => ({
  useIdentityQuery: (...args: unknown[]) => useQuery(...args),
}));
const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
jest.mock('@/utils/fetchJson', () => ({ fetchJson: jest.fn().mockResolvedValue([]) }));
jest.mock('@/hooks/useRenounceVehiclePermissions', () => ({
  useRenounceVehiclePermissions: () => ({ renounce: jest.fn() }),
}));
jest.mock('@/hooks/subjects/useSubjectQuery', () => ({
  useSubjectQuery: () => ({ isLoading: false, error: null, data: null }),
}));
import { VehicleDetailsTable } from '@/app/license/[tokenId]/vehicles/components/VehicleDetailsTable';

const render = (ui: React.ReactElement) =>
  rtlRender(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {ui}
    </QueryClientProvider>,
  );

const vehicle = (sacd: unknown) => ({
  tokenId: 7,
  tokenDID: 'did:erc721:1:0xabc:7',
  definition: { make: 'Tesla', model: 'Model 3', year: 2022 },
  aftermarketDevice: null,
  syntheticDevice: null,
  sacd,
});

const mockSingle = (single: Record<string, unknown>) =>
  useQuery.mockImplementation((_doc, opts) =>
    opts?.skip
      ? { data: undefined, loading: false, error: undefined, refetch: jest.fn() }
      : { refetch: jest.fn(), loading: false, error: undefined, ...single },
  );

describe('VehicleDetailsTable token ID search', () => {
  beforeEach(() => {
    useQuery.mockReset();
    push.mockClear();
  });

  it('says the vehicle is not shared when it has no permissions for the license', () => {
    mockSingle({ data: { vehicle: vehicle(null) } });
    render(
      <VehicleDetailsTable clientId="0xaaa" licenseTokenId={42} tokenIdSearch={7} />,
    );
    expect(screen.getByText(/isn't shared with this license/)).toBeInTheDocument();
  });

  it('shows a lookup error instead of "not found"', () => {
    mockSingle({ error: new Error('boom') });
    render(
      <VehicleDetailsTable clientId="0xaaa" licenseTokenId={42} tokenIdSearch={7} />,
    );
    expect(screen.getByText(/Couldn't look up vehicle 7: boom/)).toBeInTheDocument();
    expect(screen.queryByText(/No vehicle has token ID/)).toBeNull();
  });

  it('opens a row under its license', () => {
    mockSingle({ data: { vehicle: vehicle({ permissions: '0x1' }) } });
    render(
      <VehicleDetailsTable clientId="0xaaa" licenseTokenId={42} tokenIdSearch={7} />,
    );
    fireEvent.click(screen.getByText('did:erc721:1:0xabc:7'));
    expect(push).toHaveBeenCalledWith('/license/42/vehicles/7');
  });

  it('opens the renounce modal from the row menu of a shared vehicle', () => {
    mockSingle({ data: { vehicle: vehicle({ permissions: '0x1' }) } });
    render(
      <VehicleDetailsTable clientId="0xaaa" licenseTokenId={42} tokenIdSearch={7} />,
    );
    fireEvent.click(screen.getByLabelText('Row actions'));
    fireEvent.click(screen.getByText('Renounce access'));
    expect(screen.getByText('Token ID: 7')).toBeInTheDocument();
  });

  it('identifies a vehicle by its short DID alone, with the full DID on hover', () => {
    const did = 'did:erc721:137:0xbA5738a18d83D41847dfFbDC6101d37C69c9B0cF:7';
    mockSingle({
      data: { vehicle: { ...vehicle({ permissions: '0x1' }), tokenDID: did } },
    });
    render(
      <VehicleDetailsTable clientId="0xaaa" licenseTokenId={42} tokenIdSearch={7} />,
    );
    expect(screen.queryByText('Vehicle token ID')).toBeNull();
    expect(screen.getByText('did:erc721:137:0xbA57…c9B0cF:7')).toHaveAttribute(
      'title',
      did,
    );
    expect(screen.queryByText(did)).toBeNull();
  });
});

describe('VehicleDetailsTable list', () => {
  beforeEach(() => useQuery.mockReset());

  it('says an empty list is empty', () => {
    mockSingle({ data: { vehicles: { nodes: [], totalCount: 0, pageInfo: {} } } });
    render(
      <VehicleDetailsTable clientId="0xaaa" licenseTokenId={42} tokenIdSearch={null} />,
    );
    expect(screen.getByText('Showing 0 of 0')).toBeInTheDocument();
    expect(screen.queryByText(/Showing 1–0/)).toBeNull();
  });
});
