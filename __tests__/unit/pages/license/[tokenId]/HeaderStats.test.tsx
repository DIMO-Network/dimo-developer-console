import { render, screen, waitFor } from '@testing-library/react';

const mockDevJwts = { authenticated: true };
const mockTeam = { isMember: false };
const mockFlags = { dataAccess: false };
jest.mock('@/hooks/useTeam', () => ({ useTeam: () => mockTeam }));
jest.mock('@/utils/featureFlags', () => ({
  get TEAM_DATA_ACCESS_ENABLED() {
    return mockFlags.dataAccess;
  },
}));
jest.mock('@/hooks/useIdentityQuery', () => ({
  useIdentityQuery: () => ({ data: { vehicles: { totalCount: 1204 } }, loading: false }),
}));
jest.mock('@/hooks/useEventEmitter', () => ({
  useEventEmitter: () => ({ eventData: null }),
}));
jest.mock('@/hooks/useGetDevJwts', () => ({
  useGetDevJwts: () => ({
    isAuthenticatedAsDev: mockDevJwts.authenticated,
    devJwts: mockDevJwts.authenticated ? [{ token: 'dev.jwt' }] : [],
    refetch: jest.fn(),
  }),
}));
import { HeaderStats } from '@/app/license/[tokenId]/components/HeaderStats';

const respond = (status: number, body: unknown) =>
  Promise.resolve({ ok: status >= 200 && status < 300, status, json: async () => body });

const renderStats = (isOwner = true) =>
  render(<HeaderStats tokenId={42} clientId="0xabc" isOwner={isOwner} />);

describe('HeaderStats', () => {
  const fetchMock = jest.fn();
  beforeEach(() => {
    mockDevJwts.authenticated = true;
    mockTeam.isMember = false;
    mockFlags.dataAccess = false;
    fetchMock.mockReset();
    global.fetch = fetchMock as never;
  });

  it('links the vehicle count to the Vehicles tab', async () => {
    fetchMock.mockReturnValue(respond(200, { numOfCreditsUsed: 1 }));
    renderStats();
    expect(screen.getByRole('link', { name: '1,204 vehicles' })).toHaveAttribute(
      'href',
      '/license/42/vehicles',
    );
    await screen.findByText('1 credit used');
  });

  it('shows the vehicle count as plain text to a member without data access', async () => {
    mockTeam.isMember = true;
    fetchMock.mockReturnValue(respond(200, { numOfCreditsUsed: 1 }));
    renderStats(false);
    expect(screen.getByText('1,204 vehicles')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '1,204 vehicles' })).toBeNull();
    await screen.findByText('1 credit used');
  });

  it('links the vehicle count for a member once data access is on', async () => {
    mockTeam.isMember = true;
    mockFlags.dataAccess = true;
    fetchMock.mockReturnValue(respond(200, { numOfCreditsUsed: 1 }));
    renderStats(false);
    expect(screen.getByRole('link', { name: '1,204 vehicles' })).toBeInTheDocument();
    await screen.findByText('1 credit used');
  });

  it('shows the credits used', async () => {
    fetchMock.mockReturnValue(respond(200, { numOfCreditsUsed: 38210 }));
    renderStats();
    expect(await screen.findByText('38,210 credits used')).toBeInTheDocument();
  });

  it('says credit, not credits, for a single credit', async () => {
    fetchMock.mockReturnValue(respond(200, { numOfCreditsUsed: 1 }));
    renderStats();
    expect(await screen.findByText('1 credit used')).toBeInTheDocument();
    expect(screen.queryByText('1 credits used')).not.toBeInTheDocument();
  });

  it('asks for a developer JWT, on API keys, when there is none', () => {
    mockDevJwts.authenticated = false;
    renderStats();
    // The call to action stands in for the number: no dash ahead of it.
    expect(screen.queryByText('—')).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Generate a developer JWT to see usage' }),
    ).toHaveAttribute('href', '/license/42/api-keys');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends a member to Vehicles for the token when that tab is visible', () => {
    mockDevJwts.authenticated = false;
    mockTeam.isMember = true;
    mockFlags.dataAccess = true;
    renderStats(false);
    expect(
      screen.getByRole('link', { name: 'Generate a developer JWT to see usage' }),
    ).toHaveAttribute('href', '/license/42/vehicles');
  });

  it('shows plain text to a member who has no tab to make a token on', () => {
    mockDevJwts.authenticated = false;
    mockTeam.isMember = true;
    renderStats(false);
    expect(screen.queryByRole('link', { name: /developer JWT/ })).toBeNull();
    expect(screen.getByText('Generate a developer JWT to see usage')).toBeInTheDocument();
  });

  // An outage used to read as a license that had used nothing.
  it('says usage is unavailable when the tracker fails', async () => {
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockReturnValue(respond(502, { message: 'Credit usage unavailable' }));
    renderStats();
    expect(await screen.findByText('Usage unavailable right now')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.queryByText('0 credits used')).not.toBeInTheDocument();
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });

  it('sends the JWT as a header, not in the URL', async () => {
    fetchMock.mockReturnValue(respond(200, { numOfCreditsUsed: 1 }));
    renderStats();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).not.toContain('jwt');
    expect(init.headers['X-Developer-Jwt']).toBe('dev.jwt');
    await screen.findByText('1 credit used');
  });
});
