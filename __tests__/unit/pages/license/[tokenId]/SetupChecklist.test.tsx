import { useEffect } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockRegistry = jest.fn();
const mockFetchJson = jest.fn();
const mockCount = jest.fn();
jest.mock('@/hooks/useLicenseSignerRegistry', () => ({
  useLicenseSignerRegistry: (...args: unknown[]) => mockRegistry(...args),
}));
jest.mock('@/utils/fetchJson', () => ({ fetchJson: (p: string) => mockFetchJson(p) }));
jest.mock('@/hooks/useIdentityQuery', () => ({ useIdentityQuery: () => mockCount() }));
const mockTeam = jest.fn();
jest.mock('@/hooks/useTeam', () => ({ useTeam: () => mockTeam() }));
jest.mock('@/utils/featureFlags', () => ({ TEAM_DATA_ACCESS_ENABLED: true }));
jest.mock('@/hooks/useGetDevJwts', () => ({
  useGetDevJwts: () => ({ isAuthenticatedAsDev: true, refetch: jest.fn() }),
}));
jest.mock('@/app/license/[tokenId]/vehicles/components/VehicleDetailsTable', () => ({
  VehicleDetailsTable: () => <div data-testid="table" />,
}));
jest.mock('@/app/app/list/components/VehicleSimulator/VehicleSimulatorModal', () => ({
  VehicleSimulatorModal: () => null,
}));
import { SetupChecklist } from '@/app/license/[tokenId]/components/SetupChecklist';
import { VehiclesTab } from '@/app/license/[tokenId]/vehicles/components/VehiclesTab';
import {
  RedirectUriOverlayProvider,
  useRedirectUris,
} from '@/app/license/[tokenId]/components/redirectUriOverlay';
import {
  LicenseShellProvider,
  type LicenseShellValue,
} from '@/app/license/[tokenId]/components/LicenseShellContext';

const mkLicense = (uris: string[], signers: string[]) => ({
  tokenId: 42,
  alias: 'Fleet',
  clientId: '0xaaa',
  owner: '0xabc',
  redirectURIs: { nodes: uris.map((uri) => ({ uri })) },
  signers: { nodes: signers.map((address) => ({ address, enabledAt: 'x' })) },
});

const loadedRegistry = (records: Record<string, unknown> = {}) => ({
  byAddress: new Map(Object.entries(records)),
  isLoaded: true,
  isError: false,
});

const RecordUri = ({ uri }: { uri: string }) => {
  const { recordUriChange } = useRedirectUris([]);
  useEffect(() => recordUriChange(uri, true), [uri, recordUriChange]);
  return null;
};

const setup = async ({
  uris = ['https://x'],
  signers = [] as string[],
  isOwner = true,
  extra = null as React.ReactNode,
  child = <SetupChecklist />,
} = {}) => {
  const license = mkLicense(uris, signers);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    render(
      <QueryClientProvider client={client}>
        <RedirectUriOverlayProvider refetch={jest.fn().mockResolvedValue(undefined)}>
          <LicenseShellProvider
            value={
              {
                tokenId: 42,
                license,
                summary: license,
                isOwner,
                refetch: jest.fn(),
                setTrail: jest.fn(),
              } as unknown as LicenseShellValue
            }
          >
            {extra}
            {child}
          </LicenseShellProvider>
        </RedirectUriOverlayProvider>
      </QueryClientProvider>,
    );
  });
  // Let the configurations query settle.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

describe('SetupChecklist', () => {
  beforeEach(() => {
    mockTeam.mockReturnValue({
      isMember: false,
      isOwner: true,
      ownerAddress: '0xabc',
      isLoading: false,
      activeTeam: { id: 't1' },
    });
    mockRegistry.mockReturnValue(loadedRegistry());
    mockFetchJson.mockResolvedValue([]);
    mockCount.mockReturnValue({ data: { vehicles: { totalCount: 0 } }, loading: false });
  });

  it('is hidden from a non-owner and shown to the owner', async () => {
    await setup({ isOwner: false });
    expect(screen.queryByText('Set up this license')).toBeNull();
    cleanup();
    await setup();
    expect(screen.getByText('Set up this license')).toBeInTheDocument();
  });

  it('does not run the checklist queries for a non-owner', async () => {
    await setup({ isOwner: false });
    expect(mockFetchJson).not.toHaveBeenCalled();
    expect(mockRegistry).toHaveBeenCalledWith(42, false);
  });

  it('stays hidden while the key registry loads, then shows', async () => {
    mockRegistry.mockReturnValue({
      byAddress: new Map(),
      isLoaded: false,
      isError: false,
    });
    await setup();
    expect(screen.queryByText('Set up this license')).toBeNull();
    cleanup();
    mockRegistry.mockReturnValue(loadedRegistry());
    await setup();
    expect(screen.getByText('Set up this license')).toBeInTheDocument();
  });

  it('stays hidden while the sharing links load, then shows', async () => {
    mockFetchJson.mockReturnValue(new Promise(() => {}));
    await setup();
    expect(screen.queryByText('Set up this license')).toBeNull();
    cleanup();
    mockFetchJson.mockResolvedValue([]);
    await setup();
    expect(screen.getByText('Set up this license')).toBeInTheDocument();
  });

  it('is hidden once a redirect URI and a key exist, shown without the key', async () => {
    await setup({ signers: ['0xKEY'] });
    expect(screen.queryByText('Set up this license')).toBeNull();
    cleanup();
    await setup();
    expect(screen.getByText('Set up this license')).toBeInTheDocument();
  });

  it('shows progress and links the next step', async () => {
    await setup();
    expect(screen.getByText('Set up this license')).toBeInTheDocument();
    expect(screen.getByText('1 of 2 required')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Add a redirect URI/ })).toHaveAttribute(
      'href',
      '/license/42/sharing',
    );
    expect(screen.getByRole('link', { name: /Create an API key/ })).toHaveAttribute(
      'href',
      '/license/42/api-keys',
    );
  });

  it('says in text which steps are done and which are to do', async () => {
    await setup();
    const done = screen.getByRole('link', { name: /Add a redirect URI/ });
    expect(done).toHaveTextContent('Done');
    expect(done.querySelector('.sr-only')).not.toBeNull();
    expect(screen.getByRole('link', { name: /Create an API key/ })).toHaveTextContent(
      'To do',
    );
  });

  it('marks the sharing step optional and links to a new link', async () => {
    await setup();
    const link = screen.getByRole('link', { name: /Create a sharing configuration/ });
    expect(link).toHaveAttribute('href', '/license/42/sharing/new');
    expect(link).toHaveTextContent('Optional: if you use Login with DIMO');
  });

  const failedRegistry = (records: Record<string, unknown> = {}) => ({
    byAddress: new Map(Object.entries(records)),
    isLoaded: false,
    isError: true,
  });

  it('counts every Identity signer when the registry fails', async () => {
    // The registry could not say this one is a member, so it still counts.
    mockRegistry.mockReturnValue(
      failedRegistry({ '0xkey': { kind: 'MEMBER', signerAddress: '0xkey' } }),
    );
    await setup({ signers: ['0xKEY'] });
    expect(screen.queryByText('Set up this license')).toBeNull();
  });

  it('does not read a registry error as still loading', async () => {
    mockRegistry.mockReturnValue(failedRegistry());
    await setup();
    expect(screen.getByText('1 of 2 required')).toBeInTheDocument();
  });

  it('ignores the registry for a member key only once it has loaded', async () => {
    mockRegistry.mockReturnValue(
      loadedRegistry({ '0xkey': { kind: 'MEMBER', signerAddress: '0xkey' } }),
    );
    await setup({ signers: ['0xKEY'] });
    expect(screen.getByText('1 of 2 required')).toBeInTheDocument();
  });

  describe('with no team to read the registry for', () => {
    const noTeam = { isMember: false, isOwner: true, ownerAddress: '0xabc' };
    const disabledRegistry = { byAddress: new Map(), isLoaded: false, isError: false };

    it('shows the checklist when there are no keys', async () => {
      mockTeam.mockReturnValue({ ...noTeam, isLoading: false, activeTeam: null });
      mockRegistry.mockReturnValue(disabledRegistry);
      await setup();
      expect(screen.getByText('1 of 2 required')).toBeInTheDocument();
    });

    it('counts the Identity signers, so one key and one URI is done', async () => {
      mockTeam.mockReturnValue({ ...noTeam, isLoading: false, activeTeam: null });
      mockRegistry.mockReturnValue(disabledRegistry);
      await setup({ signers: ['0xKEY'] });
      expect(screen.queryByText('Set up this license')).toBeNull();
    });

    it('waits while the team is still loading', async () => {
      mockTeam.mockReturnValue({ ...noTeam, isLoading: true, activeTeam: null });
      mockRegistry.mockReturnValue(disabledRegistry);
      await setup();
      expect(screen.queryByText('Set up this license')).toBeNull();
    });
  });

  it('counts a redirect URI the overlay just recorded', async () => {
    await setup({ uris: [], signers: ['0xKEY'], extra: <RecordUri uri="https://new" /> });
    expect(screen.queryByText('Set up this license')).toBeNull();
    cleanup();
    await setup({ uris: [], signers: ['0xKEY'] });
    expect(screen.getByText('1 of 2 required')).toBeInTheDocument();
  });

  it('shows the redirect step done through the overlay', async () => {
    await setup({ uris: [], extra: <RecordUri uri="https://new" /> });
    expect(screen.getByText('1 of 2 required')).toBeInTheDocument();
  });

  it('tells an empty Vehicles tab to finish setup first', async () => {
    await setup({ child: <VehiclesTab /> });
    expect(
      screen.getByText(
        'No vehicles yet. Finish setting up this license above to start connecting vehicles.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('table')).toBeNull();
  });

  it('keeps the table once setup is complete', async () => {
    await setup({ signers: ['0xKEY'], child: <VehiclesTab /> });
    expect(screen.getByTestId('table')).toBeInTheDocument();
  });
});
