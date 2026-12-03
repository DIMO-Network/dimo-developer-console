import { useEffect } from 'react';
import { act, render, screen } from '@testing-library/react';

const mockQuery = jest.fn();
const mockTeam = jest.fn();
const mockPath = { current: '/license/42/vehicles' };
jest.mock('@/hooks/useIdentityQuery', () => ({ useIdentityQuery: () => mockQuery() }));
jest.mock('@/hooks/useTeam', () => ({ useTeam: () => mockTeam() }));
jest.mock('next/navigation', () => ({
  usePathname: () => mockPath.current,
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock('@/app/license/[tokenId]/components/HeaderStats', () => ({
  HeaderStats: () => null,
}));
jest.mock('@/app/license/[tokenId]/components/SetupChecklist', () => ({
  SetupChecklist: () => null,
}));
jest.mock('@/components/WorkspaceNameModal', () => ({ WorkspaceNameModal: () => null }));
jest.mock('@/components/CopyableRow', () => ({ CopyableRow: () => null }));
import { LicenseShell } from '@/app/license/[tokenId]/components/LicenseShell';
import { useLicenseShell } from '@/app/license/[tokenId]/components/LicenseShellContext';

const license = {
  tokenId: 42,
  alias: 'My Fleet App',
  clientId: '0xclient',
  owner: '0xowner',
  redirectURIs: { nodes: [] },
  signers: { nodes: [] },
};

const Trail = ({ label }: { label: string }) => {
  const { setTrail } = useLicenseShell();
  useEffect(() => setTrail(label), [label, setTrail]);
  return null;
};

const open = async (children: React.ReactNode = null) => {
  mockQuery.mockReturnValue({
    data: { developerLicense: license },
    loading: false,
    refetch: jest.fn(),
  });
  await act(async () => {
    render(
      <LicenseShell params={Promise.resolve({ tokenId: '42' })}>{children}</LicenseShell>,
    );
  });
};

describe('LicenseShell', () => {
  beforeEach(() => {
    mockPath.current = '/license/42/vehicles';
    mockTeam.mockReturnValue({ isMember: false, isOwner: true, ownerAddress: '0xowner' });
  });

  it('shows the license and a link per tab', async () => {
    await open(<p>tab body</p>);
    expect(screen.getByText('#42').parentElement).toHaveTextContent('My Fleet App#42');
    expect(screen.getByText('tab body')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Vehicles' })).toHaveAttribute(
      'href',
      '/license/42/vehicles',
    );
    expect(screen.getByRole('link', { name: 'Sharing configurations' })).toHaveAttribute(
      'href',
      '/license/42/sharing',
    );
    expect(screen.getByRole('link', { name: 'Branding' })).toHaveAttribute(
      'href',
      '/license/42/branding',
    );
    expect(screen.getByRole('link', { name: 'Developer access' })).toHaveAttribute(
      'href',
      '/license/42/access',
    );
  });

  it('marks the parent tab current on a nested page', async () => {
    mockPath.current = '/license/42/sharing/new';
    await open();
    expect(screen.getByRole('link', { name: 'Sharing configurations' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: 'Vehicles' })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('hides Vehicles from a member without data access', async () => {
    mockTeam.mockReturnValue({ isMember: true, isOwner: false, ownerAddress: '0xowner' });
    await open();
    expect(screen.queryByRole('link', { name: 'Vehicles' })).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Sharing configurations' }),
    ).toBeInTheDocument();
  });

  it('says the license was not found, and links back to the licenses', async () => {
    mockQuery.mockReturnValue({
      data: { developerLicense: null },
      loading: false,
      refetch: jest.fn(),
    });
    await act(async () => {
      render(
        <LicenseShell params={Promise.resolve({ tokenId: '42' })}>{null}</LicenseShell>,
      );
    });
    expect(screen.getByText("We couldn't find that license.")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to licenses' })).toHaveAttribute(
      'href',
      '/licenses',
    );
  });

  it('keeps the page when a background refetch fails', async () => {
    mockQuery.mockReturnValue({
      data: { developerLicense: license },
      error: new Error('network'),
      loading: false,
      refetch: jest.fn(),
    });
    await act(async () => {
      render(
        <LicenseShell params={Promise.resolve({ tokenId: '42' })}>
          <p>tab body</p>
        </LicenseShell>,
      );
    });
    expect(screen.getByText('tab body')).toBeInTheDocument();
    expect(
      screen.queryByText('There was an error fetching the license details'),
    ).toBeNull();
  });

  it('shows the load error when there is no data', async () => {
    mockQuery.mockReturnValue({
      data: undefined,
      error: new Error('network'),
      loading: false,
      refetch: jest.fn(),
    });
    await act(async () => {
      render(
        <LicenseShell params={Promise.resolve({ tokenId: '42' })}>{null}</LicenseShell>,
      );
    });
    expect(screen.queryByText('#42')).toBeNull();
    expect(
      screen.getByText('There was an error fetching the license details'),
    ).toBeInTheDocument();
  });

  it('names the breadcrumb and the tab bar', async () => {
    await open();
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toBeInTheDocument();
    expect(
      screen.getByRole('navigation', { name: 'License sections' }),
    ).toBeInTheDocument();
  });

  it('adds the trail a page sets to the breadcrumb', async () => {
    await open(<Trail label="Toyota Camry 2020" />);
    const breadcrumb = screen.getByText('Toyota Camry 2020').closest('nav');
    expect(breadcrumb).toHaveTextContent('Licenses/My Fleet App/Toyota Camry 2020');
    expect(screen.getByRole('link', { name: 'Licenses' })).toHaveAttribute(
      'href',
      '/licenses',
    );
  });
});
