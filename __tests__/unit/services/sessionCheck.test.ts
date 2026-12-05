/**
 * @jest-environment node
 */
jest.mock('@/services/user', () => ({ getUserByToken: jest.fn() }));
// middlewareUtils (read below for its exports) imports jose (ESM) at load time.
jest.mock('jose', () => ({ createRemoteJWKSet: jest.fn(), jwtVerify: jest.fn() }));
// The real SDK, which a test can make throw what it throws before sending.
jest.mock('@dimo-network/transactions/accounts', () => {
  const actual = jest.requireActual('@dimo-network/transactions/accounts');
  return { ...actual, getMeWithSession: jest.fn(actual.getMeWithSession) };
});
import { getMeWithSession, UsageError } from '@dimo-network/transactions/accounts';
import { getUserByToken } from '@/services/user';
import { ACCOUNT_LOOKUP_TIMEOUT_MS, checkSession } from '@/services/sessionCheck';

const ACCOUNTS = 'https://accounts.test';
// Turnkey's session JWT, as the sign-in got it (opaque to the console).
const ACCOUNT_SESSION = 'tk.session.jwt';

const compliantUser = {
  email: 'dev@dimo.test',
  name: 'Dev',
  team: { id: 't1' },
  role: 'OWNER',
};

// accounts' GET /api/v2/me answer (MeResponse).
const me = (overrides: Record<string, unknown> = {}) => ({
  did: null,
  email: 'dev@dimo.test',
  emailVerified: true,
  subOrganizationId: 'sub-1',
  walletAddress: '0x00000000000000000000000000000000000000aa',
  smartAccount: {
    address: '0x00000000000000000000000000000000000000bb',
    chain: 'POLYGON',
  },
  hasPasskey: true,
  credentialIds: ['cred-1'],
  hasPhone: false,
  ...overrides,
});
const answer = (status: number, body: unknown) => ({
  ok: status < 400,
  status,
  text: async () => JSON.stringify(body),
  headers: { get: () => null },
});

const fetchMock = jest.fn();
const realFetch = global.fetch;
const realAccounts = process.env.NEXT_PUBLIC_GA_API;
beforeAll(() => {
  process.env.NEXT_PUBLIC_GA_API = ACCOUNTS;
  global.fetch = fetchMock as unknown as typeof fetch;
});
afterAll(() => {
  process.env.NEXT_PUBLIC_GA_API = realAccounts;
  global.fetch = realFetch;
});

const sentTo = () => fetchMock.mock.calls.map(([url]) => String(url));

describe('checkSession', () => {
  let now = 0;
  beforeEach(() => {
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    (getUserByToken as jest.Mock).mockImplementation(async () => {
      now += 2_500; // console-api took 2.5 s
      return compliantUser;
    });
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(answer(200, me()));
  });
  afterEach(() => jest.restoreAllMocks());

  it('the session check reads getMe, and the moved-account cookie is gone', async () => {
    await expect(checkSession('jwt', ACCOUNT_SESSION)).resolves.toEqual({ status: 'ok' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${ACCOUNTS}/api/v2/me`);
    expect(init.method).toBe('GET');
    expect(new Headers(init.headers).get('authorization')).toBe(
      `Bearer ${ACCOUNT_SESSION}`,
    );
    // Not the v1 lookup by email.
    expect(sentTo().some((sent) => sent.includes('/api/account/'))).toBe(false);
    expect(Object.keys(await import('@/utils/middlewareUtils'))).not.toContain(
      'ACCOUNT_MOVED_COOKIE',
    );
  });

  it('gives both lookups one deadline: accounts gets what console-api left', async () => {
    const timeout = jest.spyOn(AbortSignal, 'timeout');
    now = 10_000;
    await expect(checkSession('jwt', ACCOUNT_SESSION, 3_000)).resolves.toEqual({
      status: 'ok',
    });
    expect(getUserByToken).toHaveBeenCalledWith('jwt', 3_000);
    expect(timeout).toHaveBeenCalledWith(500);
  });

  it('sends nothing more once the deadline has passed', async () => {
    now = 10_000;
    await expect(checkSession('jwt', ACCOUNT_SESSION, 2_000)).rejects.toThrow(
      'ran out of time',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps the proxy's own timeouts without a budget", async () => {
    const timeout = jest.spyOn(AbortSignal, 'timeout');
    await checkSession(undefined, ACCOUNT_SESSION);
    expect(getUserByToken).toHaveBeenCalledWith(undefined, undefined);
    expect(timeout).toHaveBeenCalledWith(ACCOUNT_LOOKUP_TIMEOUT_MS);
  });

  // A session from before the console moved to accounts v2 has no account
  // session to check: it ends, and the person signs in again once.
  it('ends a session with no account session, asking no one', async () => {
    await expect(checkSession('jwt', undefined)).resolves.toEqual({ status: 'ended' });
    await expect(checkSession('jwt', '')).resolves.toEqual({ status: 'ended' });
    expect(getUserByToken).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([401, 403])(
    'ends a session whose account session accounts refuses (%i)',
    async (status) => {
      fetchMock.mockResolvedValue(
        answer(status, { error: { code: 'unauthenticated', message: 'no' } }),
      );
      await expect(checkSession('jwt', ACCOUNT_SESSION)).resolves.toEqual({
        status: 'ended',
      });
    },
  );

  // The cookie is the browser's to write: one that isn't a JWT (a newline, a
  // character outside Latin-1, which no header can carry) is no session, and
  // must not reach the proxy's error path, which lets ?error= pages through.
  it.each([
    ['a newline', 'tk.session\njwt'],
    ['a character outside Latin-1', 'tk.session.jwt\u20ac'],
    ['a non-Latin-1 part', 'tk.\u4e2d.jwt'],
    ['no JWT shape', 'not-a-jwt'],
    ['an extra part', 'tk.session.jwt.extra'],
  ])(
    'ends a session whose account session has %s, asking no one',
    async (_name, cookie) => {
      await expect(checkSession('jwt', cookie)).resolves.toEqual({ status: 'ended' });
      expect(getUserByToken).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([400, 422])(
    'ends a session whose account session accounts refuses as malformed (%i)',
    async (status) => {
      fetchMock.mockResolvedValue(answer(status, { error: { code: 'bad_request' } }));
      await expect(checkSession('jwt', ACCOUNT_SESSION)).resolves.toEqual({
        status: 'ended',
      });
    },
  );

  it("ends a session the SDK won't send (UsageError)", async () => {
    (getMeWithSession as jest.Mock).mockRejectedValueOnce(
      new UsageError('session_required', 'a session is required'),
    );
    await expect(checkSession('jwt', ACCOUNT_SESSION)).resolves.toEqual({
      status: 'ended',
    });
  });

  // Too many requests, or accounts down (a 404 is no answer of /v2/me's: a
  // rollback or a deploy out of order): not a verdict on the session.
  it.each([404, 429, 500, 502, 503])(
    "leaves %i to the proxy's error path",
    async (status) => {
      fetchMock.mockResolvedValue(answer(status, { error: { code: 'unavailable' } }));
      await expect(checkSession('jwt', ACCOUNT_SESSION)).rejects.toThrow();
    },
  );

  it("ends a session whose account session is another person's account", async () => {
    fetchMock.mockResolvedValue(answer(200, me({ email: 'someone@else.test' })));
    await expect(checkSession('jwt', ACCOUNT_SESSION)).resolves.toEqual({
      status: 'ended',
    });
  });

  it('matches the email whatever its case', async () => {
    fetchMock.mockResolvedValue(answer(200, me({ email: 'DEV@dimo.test' })));
    await expect(checkSession('jwt', ACCOUNT_SESSION)).resolves.toEqual({ status: 'ok' });
  });

  it('sends an account still onboarding to its step', async () => {
    (getUserByToken as jest.Mock).mockResolvedValueOnce({ ...compliantUser, team: null });
    await expect(checkSession('jwt', ACCOUNT_SESSION)).resolves.toEqual({
      status: 'unfinished',
      missingFlow: 'build-for',
    });
  });

  // Not a verdict on the session: the proxy's error handling takes it.
  it('throws when accounts fails', async () => {
    fetchMock.mockResolvedValue(answer(503, { error: { code: 'unavailable' } }));
    await expect(checkSession('jwt', ACCOUNT_SESSION)).rejects.toThrow();
  });
});
