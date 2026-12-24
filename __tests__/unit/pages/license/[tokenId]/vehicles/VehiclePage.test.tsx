import React from 'react';
import { render as rtlRender, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const render = (ui: React.ReactElement) =>
  rtlRender(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

let params = new URLSearchParams();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/license/42/vehicles/190231',
  useSearchParams: () => params,
}));
const setTrail = jest.fn();
let shellLicense: LocalDeveloperLicense;
jest.mock('@/app/license/[tokenId]/components/LicenseShellContext', () => ({
  useLicenseShell: () => ({ tokenId: 42, setTrail }),
  useShellLicense: () => shellLicense,
}));
jest.mock('@/hooks/useIdentityQuery', () => ({
  useIdentityQuery: jest.fn(),
}));
jest.mock('@/components/Webhooks/hooks/useValidDeveloperLicenses', () => ({
  useValidDeveloperLicenses: jest.fn(),
}));
jest.mock('@/hooks/useGetDevJwts', () => ({ useGetDevJwts: jest.fn() }));
jest.mock('@/hooks/useGlobalAccount', () => ({ useGlobalAccount: jest.fn() }));
jest.mock('@/hooks/subjects/useSubjectFreshness', () => ({
  useSubjectFreshness: jest.fn(),
}));
jest.mock('@/hooks/subjects/useSubjectQuery', () => ({
  ...jest.requireActual('@/hooks/subjects/useSubjectQuery'),
  useSubjectQuery: jest.fn(),
}));
jest.mock('@/components/GenerateDevJWT', () => ({
  GenerateDevJWT: () => <button>Generate developer JWT</button>,
}));

import { useIdentityQuery as useQuery } from '@/hooks/useIdentityQuery';
import { useValidDeveloperLicenses } from '@/components/Webhooks/hooks/useValidDeveloperLicenses';
import { useGetDevJwts } from '@/hooks/useGetDevJwts';
import { useGlobalAccount } from '@/hooks/useGlobalAccount';
import { useSubjectFreshness } from '@/hooks/subjects/useSubjectFreshness';
import { useSubjectQuery } from '@/hooks/subjects/useSubjectQuery';
import { LocalDeveloperLicense } from '@/types/webhook';
import { DataApiError } from '@/services/subjects/client';
import { VehiclePage } from '@/app/license/[tokenId]/vehicles/[vehicleTokenId]/components/VehiclePage';

const lic = (clientId: string, alias: string, tokenId = 42) =>
  new LocalDeveloperLicense({
    alias,
    clientId,
    tokenId,
    redirectURIs: { nodes: [{ uri: 'https://x' }] },
  });
const vehicle = (grantees: string[]) => ({
  tokenId: 190231,
  tokenDID: 'did:erc721:80002:0x45fbCD3ef7361d156e8b16F5538AE36DEdf61Da8:190231',
  owner: '0x9f1e2d3c4b5a69788796a5b4c3d2e1f0a9b8c7d6',
  mintedAt: '2026-04-11T09:00:00Z',
  imageURI: '',
  definition: { id: 'toyota_rav4_2024', make: 'Toyota', model: 'RAV4', year: 2024 },
  aftermarketDevice: null,
  syntheticDevice: null,
  sacds: {
    nodes: grantees.map((g) => ({
      grantee: g,
      permissions: '0x3fc',
      createdAt: '2026-08-02T00:00:00Z',
      expiresAt: '2027-08-02T00:00:00Z',
      source: 'ipfs://x',
    })),
  },
  privileges: { nodes: [] },
});

beforeEach(() => {
  params = new URLSearchParams();
  setTrail.mockClear();
  shellLicense = lic('0xaaa', 'Fleet Pulse');
  (useGlobalAccount as jest.Mock).mockReturnValue({
    currentUser: { smartContractAddress: '0xowner' },
  });
  (useValidDeveloperLicenses as jest.Mock).mockReturnValue({
    developerLicenses: [lic('0xaaa', 'Fleet Pulse'), lic('0xbbb', 'Other')],
    loading: false,
  });
  (useGetDevJwts as jest.Mock).mockReturnValue({
    isAuthenticatedAsDev: true,
    refetch: jest.fn(),
  });
  (useSubjectFreshness as jest.Mock).mockReturnValue({
    byDid: {},
    isLoading: false,
    error: null,
  });
  (useSubjectQuery as jest.Mock).mockReturnValue({
    data: undefined,
    isLoading: false,
    error: null,
  });
});

describe('VehiclePage', () => {
  it('renders the header and reads the vehicle with the shell license', () => {
    (useQuery as unknown as jest.Mock).mockReturnValue({
      data: { vehicle: vehicle(['0xAAA']) },
      loading: false,
    });
    render(<VehiclePage tokenId={190231} />);
    expect(screen.getByRole('heading', { name: 'Toyota RAV4 2024' })).toBeInTheDocument();
    expect(screen.getByText('#190231')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Summary' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(useSubjectFreshness).toHaveBeenLastCalledWith(
      expect.objectContaining({ clientId: '0xaaa', enabled: true }),
    );
  });

  it('shows the not-shared notice and asks for no data when the shell license has no grant', () => {
    (useQuery as unknown as jest.Mock).mockReturnValue({
      data: { vehicle: vehicle(['0xccc']) },
      loading: false,
    });
    render(<VehiclePage tokenId={190231} />);
    expect(
      screen.getByText("This vehicle isn't shared with this license"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /The owner hasn't granted this license access to this vehicle's data/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Summary' })).toBeDisabled();
    expect(useSubjectFreshness).toHaveBeenLastCalledWith(
      expect.objectContaining({ enabled: false }),
    );
    // No data request may run for a vehicle no license can read.
    const enabled = (m: jest.Mock) =>
      m.mock.calls.filter(([input]) => input.enabled === true);
    expect(enabled(useSubjectFreshness as jest.Mock)).toHaveLength(0);
    expect(enabled(useSubjectQuery as jest.Mock)).toHaveLength(0);
    expect((useSubjectQuery as jest.Mock).mock.calls.length).toBeGreaterThan(0);
    expect(screen.getAllByText('No access').length).toBeGreaterThan(0);
  });

  it('does not depend on the user license list to read a vehicle the shell license is granted', () => {
    (useValidDeveloperLicenses as jest.Mock).mockReturnValue({
      developerLicenses: [],
      loading: false,
    });
    (useQuery as unknown as jest.Mock).mockReturnValue({
      data: { vehicle: vehicle(['0xAAA']) },
      loading: false,
    });
    render(<VehiclePage tokenId={190231} />);
    expect(screen.queryByText(/isn't shared with this license/)).toBeNull();
    expect(useSubjectFreshness).toHaveBeenLastCalledWith(
      expect.objectContaining({ clientId: '0xaaa', enabled: true }),
    );
  });

  it('links to the other valid licenses the vehicle is shared with', () => {
    (useValidDeveloperLicenses as jest.Mock).mockReturnValue({
      developerLicenses: [
        lic('0xaaa', 'Fleet Pulse', 42),
        lic('0xbbb', 'Other App', 7),
        lic('0xccc', 'Not Granted', 8),
      ],
      loading: false,
    });
    (useQuery as unknown as jest.Mock).mockReturnValue({
      data: { vehicle: vehicle(['0xAAA', '0xBBB']) },
      loading: false,
    });
    render(<VehiclePage tokenId={190231} />);
    expect(screen.getByText('Also shared with')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Other App' })).toHaveAttribute(
      'href',
      '/license/7/vehicles/190231',
    );
    expect(screen.queryByRole('link', { name: 'Not Granted' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Fleet Pulse' })).toBeNull();
  });

  it('shows not-shared for the shell license while linking to another license that is granted', () => {
    (useValidDeveloperLicenses as jest.Mock).mockReturnValue({
      developerLicenses: [lic('0xaaa', 'Fleet Pulse', 42), lic('0xbbb', 'Other App', 7)],
      loading: false,
    });
    (useQuery as unknown as jest.Mock).mockReturnValue({
      data: { vehicle: { ...vehicle(['0xbbb']), tokenId: 1234 } },
      loading: false,
    });
    render(<VehiclePage tokenId={1234} />);
    expect(
      screen.getByText("This vehicle isn't shared with this license"),
    ).toBeInTheDocument();
    expect(screen.getByText('Also shared with')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Other App' })).toHaveAttribute(
      'href',
      '/license/7/vehicles/1234',
    );
    expect(useSubjectFreshness).toHaveBeenLastCalledWith(
      expect.objectContaining({ enabled: false }),
    );
  });

  it('sets the breadcrumb trail to the vehicle name and clears it on unmount', () => {
    (useQuery as unknown as jest.Mock).mockReturnValue({
      data: {
        vehicle: {
          ...vehicle(['0xaaa']),
          definition: { id: 'x', make: 'Toyota', model: 'Camry', year: 2020 },
        },
      },
      loading: false,
    });
    const { unmount } = render(<VehiclePage tokenId={190231} />);
    expect(setTrail).toHaveBeenCalledWith('Toyota Camry 2020');
    unmount();
    expect(setTrail).toHaveBeenLastCalledWith(null);
  });

  it('falls back to the generic name in the trail when the definition is unknown', () => {
    (useQuery as unknown as jest.Mock).mockReturnValue({
      data: { vehicle: { ...vehicle(['0xaaa']), definition: null } },
      loading: false,
    });
    render(<VehiclePage tokenId={190231} />);
    expect(setTrail).toHaveBeenCalledWith('Vehicle 190231');
  });

  it('shows the sharing panel for a vehicle no license can read', () => {
    params = new URLSearchParams('subject=sharing');
    (useQuery as unknown as jest.Mock).mockReturnValue({
      data: { vehicle: vehicle(['0xccc']) },
      loading: false,
    });
    render(<VehiclePage tokenId={190231} />);
    expect(screen.getByRole('heading', { name: 'Apps with access' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /View terms/ }).length).toBeGreaterThan(0);
    expect(screen.getAllByText('No access').length).toBeGreaterThan(0);
  });

  it('asks for a developer JWT when the license has none stored', () => {
    (useQuery as unknown as jest.Mock).mockReturnValue({
      data: { vehicle: vehicle(['0xaaa']) },
      loading: false,
    });
    (useGetDevJwts as jest.Mock).mockReturnValue({
      isAuthenticatedAsDev: false,
      refetch: jest.fn(),
    });
    render(<VehiclePage tokenId={190231} />);
    expect(
      screen.getByText('Generate a developer JWT to read this vehicle'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Generate developer JWT' }),
    ).toBeInTheDocument();
  });

  it('treats a refused token exchange as not shared with the selected license', () => {
    (useQuery as unknown as jest.Mock).mockReturnValue({
      data: { vehicle: vehicle(['0xaaa']) },
      loading: false,
    });
    (useSubjectFreshness as jest.Mock).mockReturnValue({
      byDid: {},
      errorByDid: {},
      isLoading: false,
      error: new DataApiError(403, 'NOT_SHARED', 'This asset is not shared'),
      refetch: jest.fn(),
    });
    render(<VehiclePage tokenId={190231} />);
    expect(
      screen.getByRole('heading', { name: "This vehicle isn't shared with Fleet Pulse" }),
    ).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Summary' })).toBeDisabled();
    expect(screen.getAllByText('No access').length).toBeGreaterThan(0);
    // The request that found out stays enabled; the page doesn't flip it off.
    expect(useSubjectFreshness).toHaveBeenLastCalledWith(
      expect.objectContaining({ enabled: true }),
    );
  });

  it('asks for a new developer JWT when the proxy refuses the stored one', () => {
    (useQuery as unknown as jest.Mock).mockReturnValue({
      data: { vehicle: vehicle(['0xaaa']) },
      loading: false,
    });
    const refetch = jest.fn();
    (useSubjectFreshness as jest.Mock).mockReturnValue({
      byDid: {},
      errorByDid: {},
      isLoading: false,
      error: new DataApiError(401, 'DEV_JWT_INVALID', 'Token exchange rejected'),
      refetch,
    });
    render(<VehiclePage tokenId={190231} />);
    expect(
      screen.getByRole('heading', {
        name: 'Your developer JWT for Fleet Pulse has expired',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Generate a new one to keep reading this vehicle.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Generate developer JWT' }),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Needs a new developer JWT').length).toBeGreaterThan(0);
    expect(screen.getByRole('tab', { name: 'Summary' })).toBeDisabled();
  });

  it('says so when the vehicle does not exist', () => {
    (useQuery as unknown as jest.Mock).mockReturnValue({
      data: { vehicle: null },
      loading: false,
    });
    render(<VehiclePage tokenId={1} />);
    expect(screen.getByText('No vehicle has token ID 1.')).toBeInTheDocument();
  });
});
