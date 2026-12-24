import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockTeam = { isMember: false };
const mockFlags = { dataAccess: false };
jest.mock('@/hooks/useTeam', () => ({ useTeam: () => mockTeam }));
jest.mock('@/utils/featureFlags', () => ({
  get TEAM_DATA_ACCESS_ENABLED() {
    return mockFlags.dataAccess;
  },
}));
jest.mock('@/hooks/useIdentityQuery', () => ({
  useIdentityQuery: () => ({ data: { vehicles: { totalCount: 7 } }, loading: false }),
}));
jest.mock('@/utils/fetchJson', () => ({ fetchJson: () => Promise.resolve([]) }));
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
import { LicenseCard } from '@/components/LicenseCard/LicenseCard';

const license = { alias: 'Fleet', tokenId: 42, clientId: '0xabc', owner: '0xowner' };

const renderCard = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LicenseCard license={license as never} />
    </QueryClientProvider>,
  );

describe('LicenseCard', () => {
  beforeEach(() => {
    mockTeam.isMember = false;
    mockFlags.dataAccess = false;
  });

  it('links the vehicle count to the Vehicles tab', () => {
    renderCard();
    expect(screen.getByRole('link', { name: '7' })).toHaveAttribute(
      'href',
      '/license/42/vehicles',
    );
  });

  it('shows the count as plain text to a member without data access', () => {
    mockTeam.isMember = true;
    renderCard();
    expect(screen.getByText('7')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '7' })).toBeNull();
  });
});
