import { render, screen, waitFor } from '@testing-library/react';

const mockDevJwts = { authenticated: true };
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

const renderStats = () => render(<HeaderStats tokenId={42} clientId="0xabc" />);

describe('HeaderStats', () => {
  const fetchMock = jest.fn();
  beforeEach(() => {
    mockDevJwts.authenticated = true;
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

  it('asks for a developer token, on Developer access, when there is none', () => {
    mockDevJwts.authenticated = false;
    renderStats();
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Create a developer token to see usage' }),
    ).toHaveAttribute('href', '/license/42/access');
    expect(fetchMock).not.toHaveBeenCalled();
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
