/**
 * @jest-environment node
 */
import {
  deregisterVehicleFromSimulator,
  registerVehicleWithSimulator,
} from '@/actions/simulatedVehicles';

jest.mock('@/services/dimoDevAPI', () => ({ dimoDevAPIClient: jest.fn() }));

const fetchMock = jest.fn();
const ORIGINAL_SECRET = process.env.VEHICLE_SIMULATOR_WEBHOOK_SECRET;

const okResponse = (body: unknown) =>
  ({ ok: true, json: async () => body, text: async () => '' }) as Response;

const headersOf = (call: unknown[]) =>
  ((call[1] as RequestInit).headers ?? {}) as Record<string, string>;

beforeEach(() => {
  global.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => {
  if (ORIGINAL_SECRET === undefined) delete process.env.VEHICLE_SIMULATOR_WEBHOOK_SECRET;
  else process.env.VEHICLE_SIMULATOR_WEBHOOK_SECRET = ORIGINAL_SECRET;
});

const register = () =>
  registerVehicleWithSimulator({
    tokenId: 7,
    ownerWalletAddress: '0xabc',
    make: 'Toyota',
    model: 'RAV4',
    year: 2024,
  });

describe('simulator webhook secret', () => {
  it('sends x-webhook-secret on register when configured', async () => {
    process.env.VEHICLE_SIMULATOR_WEBHOOK_SECRET = 's3cret';
    fetchMock.mockResolvedValue(okResponse({ token_id: 7, status: 'active' }));

    await register();

    const headers = headersOf(fetchMock.mock.calls[0]);
    expect(headers['x-webhook-secret']).toBe('s3cret');
    expect(headers['Content-Type']).toBe('application/json');
  });

  it('sends x-webhook-secret on deregister when configured', async () => {
    process.env.VEHICLE_SIMULATOR_WEBHOOK_SECRET = 's3cret';
    fetchMock.mockResolvedValue(okResponse({ token_id: 7, status: 'deactivated' }));

    await deregisterVehicleFromSimulator({ tokenId: 7 });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/api\/vehicles\/7$/);
    expect((init as RequestInit).method).toBe('DELETE');
    expect(headersOf(fetchMock.mock.calls[0])['x-webhook-secret']).toBe('s3cret');
  });

  it('omits the header when the secret is not configured', async () => {
    delete process.env.VEHICLE_SIMULATOR_WEBHOOK_SECRET;
    fetchMock.mockResolvedValue(okResponse({ token_id: 7, status: 'active' }));

    await register();
    await deregisterVehicleFromSimulator({ tokenId: 7 });

    for (const call of fetchMock.mock.calls) {
      expect(headersOf(call)).not.toHaveProperty('x-webhook-secret');
    }
  });
});

describe('tokenId validation', () => {
  it.each([0, -1, 1.5, Number.NaN, '1/../../simulate', '7?x=1'])(
    'refuses tokenId %p without calling the simulator',
    async (bad) => {
      process.env.VEHICLE_SIMULATOR_WEBHOOK_SECRET = 's3cret';
      const tokenId = bad as unknown as number;

      const dereg = await deregisterVehicleFromSimulator({ tokenId });
      const reg = await registerVehicleWithSimulator({
        tokenId,
        ownerWalletAddress: '0xabc',
        make: 'Toyota',
        model: 'RAV4',
        year: 2024,
      });

      expect(dereg.status).toBe('deregister_failed');
      expect(reg.status).toBe('registration_failed');
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
});
