import { fireEvent, render, screen } from '@testing-library/react';

jest.mock('@/components/Webhooks/hooks/useValidDeveloperLicenses', () => ({
  useValidDeveloperLicenses: () => ({
    developerLicenses: [],
    hasLicenseWithoutRedirectUri: false,
    loading: false,
  }),
}));
jest.mock('@/app/license/[tokenId]/vehicles/components/VehicleDetailsTable', () => ({
  VehicleDetailsTable: (props: Record<string, unknown>) => (
    <div data-testid="table">{JSON.stringify(props)}</div>
  ),
}));
jest.mock('@/app/app/list/components/VehicleSimulator/VehicleSimulatorModal', () => ({
  VehicleSimulatorModal: () => <button>Vehicle simulator</button>,
}));
const mockDevJwts = { isAuthenticatedAsDev: true, refetch: jest.fn() };
jest.mock('@/hooks/useGetDevJwts', () => ({
  useGetDevJwts: () => mockDevJwts,
}));
jest.mock('@/components/DataAccess', () => ({
  DevJwtPrompt: () => <div data-testid="jwt-prompt" />,
}));
jest.mock('@/app/license/[tokenId]/components/useSetupChecklist', () => ({
  useSetupChecklist: () => ({ visible: false }),
}));
jest.mock('@/hooks/useIdentityQuery', () => ({
  useIdentityQuery: () => ({ data: { vehicles: { totalCount: 3 } } }),
}));
jest.mock('@/hooks/useTeam', () => ({ useTeam: jest.fn() }));
import { useTeam } from '@/hooks/useTeam';
import {
  LicenseShellProvider,
  type LicenseShellValue,
} from '@/app/license/[tokenId]/components/LicenseShellContext';
import { VehiclesTab } from '@/app/license/[tokenId]/vehicles/components/VehiclesTab';

const license = {
  tokenId: 42,
  alias: 'Fleet',
  clientId: '0xaaa',
  owner: '0xabc',
  redirectURIs: { nodes: [{ uri: 'https://x' }] },
  signers: { nodes: [] },
};

const renderTab = (shellLicense: typeof license = license) =>
  render(
    <LicenseShellProvider
      value={
        {
          tokenId: 42,
          license: shellLicense,
          summary: shellLicense,
          isOwner: true,
          refetch: jest.fn(),
          setTrail: jest.fn(),
        } as unknown as LicenseShellValue
      }
    >
      <VehiclesTab />
    </LicenseShellProvider>,
  );

const tableProps = () => JSON.parse(screen.getByTestId('table').textContent!);

describe('VehiclesTab', () => {
  beforeEach(() => {
    mockDevJwts.isAuthenticatedAsDev = true;
    (useTeam as jest.Mock).mockReturnValue({
      isMember: false,
      isOwner: true,
      ownerAddress: '0xabc',
    });
  });

  // The license comes from the shell, not the valid-license list (which
  // leaves out a license without a redirect URI).
  it("shows the search and the shell license's table", () => {
    renderTab();
    expect(
      screen.getByPlaceholderText('Search by token ID or owner address'),
    ).toBeInTheDocument();
    expect(tableProps()).toMatchObject({
      clientId: '0xaaa',
      licenseTokenId: 42,
      showSources: true,
      showLastSeen: true,
    });
  });

  it('passes the search to the table', () => {
    renderTab();
    fireEvent.change(screen.getByPlaceholderText('Search by token ID or owner address'), {
      target: { value: '184223' },
    });
    expect(tableProps().tokenIdSearch).toBe(184223);
  });

  it('offers the license owner the simulator', () => {
    renderTab();
    expect(screen.getByRole('button', { name: 'Vehicle simulator' })).toBeInTheDocument();
  });

  it("doesn't offer members the simulator, which mints from their own wallet", () => {
    (useTeam as jest.Mock).mockReturnValue({
      isMember: false,
      isOwner: false,
      ownerAddress: '0xabc',
    });
    renderTab();
    expect(screen.queryByRole('button', { name: 'Vehicle simulator' })).toBeNull();
  });

  it('offers no simulator on a license another wallet owns', () => {
    (useTeam as jest.Mock).mockReturnValue({
      isMember: false,
      isOwner: true,
      ownerAddress: '0xother',
    });
    renderTab();
    expect(screen.queryByRole('button', { name: 'Vehicle simulator' })).toBeNull();
  });

  it('asks an owner without a developer JWT for one', () => {
    mockDevJwts.isAuthenticatedAsDev = false;
    renderTab();
    expect(screen.getByTestId('jwt-prompt')).toBeInTheDocument();
  });

  // A developer JWT is signed for a redirect URI, which a new license lacks:
  // the page used to throw reading the first one.
  it('asks for no developer JWT on a license without a redirect URI', () => {
    mockDevJwts.isAuthenticatedAsDev = false;
    renderTab({ ...license, redirectURIs: { nodes: [] } });
    expect(screen.queryByTestId('jwt-prompt')).toBeNull();
    expect(screen.getByTestId('table')).toBeInTheDocument();
  });

  it('tells a member without data access that vehicles are unavailable', () => {
    (useTeam as jest.Mock).mockReturnValue({
      isMember: true,
      isOwner: false,
      ownerAddress: '0xabc',
    });
    renderTab();
    expect(
      screen.getByText("Data access for team members isn't available yet."),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('table')).toBeNull();
  });
});
