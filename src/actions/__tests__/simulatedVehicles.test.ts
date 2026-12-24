/**
 * @jest-environment node
 */
import {
  deregisterVehicleFromSimulator,
  registerVehicleWithSimulator,
} from '@/actions/simulatedVehicles';
import { getUserByToken } from '@/services/user';

jest.mock('@/services/dimoDevAPI', () => ({ dimoDevAPIClient: jest.fn() }));
jest.mock('@/services/user', () => ({ getUserByToken: jest.fn() }));

const SESSION_WALLET = '0xbe39FdC86d8d906Eb5925347d6b8C18dA01c5C2B';
const OTHER_WALLET = '0x1111111111111111111111111111111111111111';

const fetchMock = jest.fn();
const getUserMock = getUserByToken as jest.Mock;
const ORIGINAL_SECRET = process.env.VEHICLE_SIMULATOR_WEBHOOK_SECRET;

const jsonResponse = (body: unknown, ok = true) =>
  ({ ok, json: async () => body, text: async () => JSON.stringify(body) }) as Response;

const identityOwner = (owner: string) => jsonResponse({ data: { vehicle: { owner } } });
const identityNotFound = () =>
  jsonResponse({
    errors: [{ message: 'No vehicle', extensions: { code: 'NOT_FOUND' } }],
    data: { vehicle: null },
  });

const isIdentityCall = (call: unknown[]) => String(call[0]).includes('identity-api');
const simulatorCalls = () => fetchMock.mock.calls.filter((c) => !isIdentityCall(c));
const headersOf = (call: unknown[]) =>
  ((call[1] as RequestInit).headers ?? {}) as Record<string, string>;

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
  getUserMock.mockResolvedValue({ address: SESSION_WALLET, email: 'dev@example.com' });
  process.env.VEHICLE_SIMULATOR_WEBHOOK_SECRET = 's3cret';
});

afterEach(() => {
  if (ORIGINAL_SECRET === undefined) delete process.env.VEHICLE_SIMULATOR_WEBHOOK_SECRET;
  else process.env.VEHICLE_SIMULATOR_WEBHOOK_SECRET = ORIGINAL_SECRET;
});

const register = (tokenId: number = 7) =>
  registerVehicleWithSimulator({ tokenId, make: 'Toyota', model: 'RAV4', year: 2024 });

// Answers identity-api calls from `identity` (one per call, the last repeats)
// and everything else as the simulator.
const route = (
  identity: (() => Response)[],
  simulator: () => Response = () => jsonResponse({ token_id: 7, status: 'active' }),
) => {
  let i = 0;
  fetchMock.mockImplementation(async (url: unknown) => {
    if (String(url).includes('identity-api')) {
      const answer = identity[Math.min(i, identity.length - 1)];
      i++;
      return answer();
    }
    return simulator();
  });
};
const identityCalls = () => fetchMock.mock.calls.filter(isIdentityCall);

describe('registerVehicleWithSimulator', () => {
  it('sends the session wallet as owner, with the secret', async () => {
    route([() => identityOwner(SESSION_WALLET)]);

    const result = await register();

    expect(result.status).toBe('active');
    const [call] = simulatorCalls();
    expect(String(call[0])).toMatch(/\/api\/vehicles\/register$/);
    expect(headersOf(call)['x-webhook-secret']).toBe('s3cret');
    expect(headersOf(call)['Content-Type']).toBe('application/json');
    const body = JSON.parse((call[1] as RequestInit).body as string);
    expect(body.owner_wallet_address).toBe(SESSION_WALLET.toLowerCase());
    expect(body.token_id).toBe(7);
  });

  it('ignores an owner the client tries to pass', async () => {
    route([() => identityOwner(SESSION_WALLET)]);

    await registerVehicleWithSimulator({
      tokenId: 7,
      make: 'Toyota',
      model: 'RAV4',
      year: 2024,
      ownerWalletAddress: OTHER_WALLET,
    } as Parameters<typeof registerVehicleWithSimulator>[0]);

    const body = JSON.parse((simulatorCalls()[0][1] as RequestInit).body as string);
    expect(body.owner_wallet_address).toBe(SESSION_WALLET.toLowerCase());
  });

  it("refuses someone else's vehicle", async () => {
    route([() => identityOwner(OTHER_WALLET)]);

    const result = await register();

    expect(result.status).toBe('registration_failed');
    expect(simulatorCalls()).toHaveLength(0);
  });

  it('refuses when identity-api gives no answer', async () => {
    route([() => jsonResponse({ errors: [{ message: 'boom' }] })]);

    const result = await register();

    expect(result.status).toBe('registration_failed');
    expect(simulatorCalls()).toHaveLength(0);
  });

  describe('while identity catches up with the mint', () => {
    beforeEach(() => {
      jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void) => {
        fn();
        return 0;
      }) as unknown as typeof setTimeout);
    });
    afterEach(() => jest.restoreAllMocks());

    it('waits for the new vehicle to be indexed, then registers it', async () => {
      route([identityNotFound, identityNotFound, () => identityOwner(SESSION_WALLET)]);

      const result = await register();

      expect(result.status).toBe('active');
      expect(identityCalls()).toHaveLength(3);
      expect(simulatorCalls()).toHaveLength(1);
    });

    it('refuses a vehicle identity never finds', async () => {
      route([identityNotFound]);

      const result = await register();

      expect(result.status).toBe('registration_failed');
      expect(identityCalls().length).toBeGreaterThan(1);
      expect(simulatorCalls()).toHaveLength(0);
    });
  });

  it.each([
    ['no session', () => getUserMock.mockRejectedValue(new Error('401'))],
    ['a session without a wallet', () => getUserMock.mockResolvedValue({ email: 'x' })],
  ])('refuses with %s', async (_label, setup) => {
    setup();

    const result = await register();

    expect(result.status).toBe('registration_failed');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('omits the secret header when it is not configured', async () => {
    delete process.env.VEHICLE_SIMULATOR_WEBHOOK_SECRET;
    route([() => identityOwner(SESSION_WALLET)]);

    await register();

    expect(headersOf(simulatorCalls()[0])).not.toHaveProperty('x-webhook-secret');
  });
});

describe('deregisterVehicleFromSimulator', () => {
  const simulatorDelete = () => jsonResponse({ token_id: 7, status: 'deactivated' });

  it('deregisters a vehicle the session wallet owns', async () => {
    fetchMock
      .mockResolvedValueOnce(identityOwner(SESSION_WALLET))
      .mockResolvedValueOnce(simulatorDelete());

    const result = await deregisterVehicleFromSimulator({ tokenId: 7 });

    expect(result.status).toBe('deactivated');
    const [call] = simulatorCalls();
    expect(String(call[0])).toMatch(/\/api\/vehicles\/7$/);
    expect((call[1] as RequestInit).method).toBe('DELETE');
    expect(headersOf(call)['x-webhook-secret']).toBe('s3cret');
  });

  it('deregisters a vehicle that is already burned', async () => {
    fetchMock
      .mockResolvedValueOnce(identityNotFound())
      .mockResolvedValueOnce(simulatorDelete());

    const result = await deregisterVehicleFromSimulator({ tokenId: 7 });

    expect(result.status).toBe('deactivated');
    expect(simulatorCalls()).toHaveLength(1);
  });

  it("refuses someone else's vehicle", async () => {
    fetchMock.mockResolvedValueOnce(identityOwner(OTHER_WALLET));

    const result = await deregisterVehicleFromSimulator({ tokenId: 7 });

    expect(result.status).toBe('deregister_failed');
    expect(simulatorCalls()).toHaveLength(0);
  });

  it('refuses when identity-api gives no answer', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ errors: [{ message: 'boom' }] }));

    const result = await deregisterVehicleFromSimulator({ tokenId: 7 });

    expect(result.status).toBe('deregister_failed');
    expect(simulatorCalls()).toHaveLength(0);
  });

  it('refuses without a session', async () => {
    getUserMock.mockRejectedValue(new Error('401'));

    const result = await deregisterVehicleFromSimulator({ tokenId: 7 });

    expect(result.status).toBe('deregister_failed');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('tokenId validation', () => {
  it.each([0, -1, 1.5, Number.NaN, 2 ** 31, '1/../../simulate', '7?x=1'])(
    'refuses tokenId %p without calling anything',
    async (bad) => {
      const tokenId = bad as unknown as number;

      const dereg = await deregisterVehicleFromSimulator({ tokenId });
      const reg = await register(tokenId);

      expect(dereg.status).toBe('deregister_failed');
      expect(reg.status).toBe('registration_failed');
      expect(fetchMock).not.toHaveBeenCalled();
      expect(getUserMock).not.toHaveBeenCalled();
    },
  );
});
