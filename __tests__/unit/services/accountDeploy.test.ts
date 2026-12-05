/**
 * @jest-environment node
 */
import { ensureDeployed } from '@/services/accountDeploy';
import { AccountNotDeployedError } from '@/services/emailCodeErrors';

// The one deploy step every sign-in and sign-up goes through before DIMO's
// challenge: DIMO auth must not rely on an undeployed account's signature.

const ACCOUNTS = 'https://accounts.test';
const SESSION = 'tk.session.jwt';

const answer = (status: number, body: unknown, retryAfter?: string) => ({
  ok: status < 400,
  status,
  text: async () => JSON.stringify(body),
  headers: {
    get: (name: string) =>
      name.toLowerCase() === 'retry-after' ? (retryAfter ?? null) : null,
  },
});
const me = (deployed: boolean) =>
  answer(200, {
    did: null,
    email: 'sam@harness.dev',
    emailVerified: true,
    subOrganizationId: 'sub-1',
    walletAddress: '0x00000000000000000000000000000000000000aa',
    smartAccount: deployed
      ? { address: '0x00000000000000000000000000000000000000bb', chain: 'POLYGON' }
      : null,
    hasPasskey: false,
    credentialIds: [],
    hasPhone: false,
  });
const running = () =>
  answer(409, { error: { code: 'conflict', message: 'deploy running' } }, '2');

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
beforeEach(() => fetchMock.mockReset());
afterEach(() => jest.useRealTimers());

const deployCalls = () =>
  fetchMock.mock.calls.filter(([url]) => String(url) === `${ACCOUNTS}/api/v2/me/deploy`);
const meReads = () =>
  fetchMock.mock.calls.filter(
    ([url, init]) => String(url) === `${ACCOUNTS}/api/v2/me` && init.method === 'GET',
  );
// Waits on setTimeout only; the SDK's promises run as usual.
const withTimers = async <T>(run: () => Promise<T>): Promise<T> => {
  jest.useFakeTimers({
    doNotFake: [
      'Date',
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'setImmediate',
    ],
  });
  const result = run();
  result.catch(() => undefined);
  await jest.runAllTimersAsync();
  return result;
};

describe('ensureDeployed', () => {
  it('asks nothing for an account that is deployed', async () => {
    await ensureDeployed(SESSION, true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('deploys an account that is not, once, on Polygon, with the session as Bearer', async () => {
    fetchMock.mockResolvedValueOnce(me(true));

    await ensureDeployed(SESSION, false);

    expect(deployCalls()).toHaveLength(1);
    const [, init] = deployCalls()[0];
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${SESSION}`);
    expect(JSON.parse(init.body)).toEqual({ chain: 'POLYGON' });
  });

  it('waits out a deploy already running (409), then reads the account again', async () => {
    fetchMock.mockResolvedValueOnce(running()).mockResolvedValueOnce(me(true));

    await withTimers(() => ensureDeployed(SESSION, false));

    expect(deployCalls()).toHaveLength(1);
    expect(meReads()).toHaveLength(1);
  });

  it('deploys again when the running deploy had not finished it', async () => {
    fetchMock
      .mockResolvedValueOnce(running())
      .mockResolvedValueOnce(me(false))
      .mockResolvedValueOnce(me(true));

    await withTimers(() => ensureDeployed(SESSION, false));

    expect(deployCalls()).toHaveLength(2);
  });

  it('gives up after three waits, as the mobile app does', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      String(url).endsWith('/deploy') ? running() : me(false),
    );

    const failure = await withTimers(() => ensureDeployed(SESSION, false)).catch(
      (e) => e,
    );

    expect(failure).toBeInstanceOf(AccountNotDeployedError);
    expect(failure.reason).toBe('AccountsError conflict 409');
    expect(deployCalls()).toHaveLength(4);
    // A deploy still running: trying again later can work.
    expect(failure.status).toBe(409);
    expect(failure.refused).toBe(false);
  });

  // accounts' 409 with no Retry-After: no kernel on the chain and DIMO's key
  // has left the root, so nothing can deploy it. Final, not a deploy running.
  it('stops at a 409 without Retry-After, refused for good', async () => {
    fetchMock.mockResolvedValueOnce(
      answer(409, {
        error: {
          code: 'conflict',
          message: 'smart account cannot be deployed on this chain',
        },
      }),
    );

    const failure = await ensureDeployed(SESSION, false).catch((e) => e);

    expect(failure).toBeInstanceOf(AccountNotDeployedError);
    expect(failure.reason).toBe('AccountsError conflict 409');
    expect(failure.status).toBe(409);
    expect(failure.refused).toBe(true);
    expect(deployCalls()).toHaveLength(1);
    expect(meReads()).toHaveLength(0);
  });

  // The status says whether trying again with the same session can help.
  it.each([400, 401, 403, 404, 422])(
    'carries the status of a deploy accounts refused (%i): refused for good',
    async (status) => {
      fetchMock.mockResolvedValueOnce(
        answer(status, { error: { code: 'bad_request', message: 'no' } }),
      );

      const failure = await ensureDeployed(SESSION, false).catch((e) => e);

      expect(failure).toBeInstanceOf(AccountNotDeployedError);
      expect(failure.status).toBe(status);
      expect(failure.refused).toBe(true);
    },
  );

  it.each([429, 500, 503])(
    'carries the status of a deploy that failed (%i), which can be tried again',
    async (status) => {
      fetchMock.mockResolvedValueOnce(
        answer(status, { error: { code: 'unavailable', message: 'no' } }),
      );

      const failure = await ensureDeployed(SESSION, false).catch((e) => e);

      expect(failure.status).toBe(status);
      expect(failure.refused).toBe(false);
    },
  );

  it('has no status when accounts could not be reached, and can be tried again', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));

    const failure = await ensureDeployed(SESSION, false).catch((e) => e);

    expect(failure).toBeInstanceOf(AccountNotDeployedError);
    expect(failure.status).toBeUndefined();
    expect(failure.refused).toBe(false);
  });

  it('says a failed deploy by name only, with no cause', async () => {
    fetchMock.mockResolvedValueOnce(
      answer(500, { error: { code: 'internal', message: 'no' } }),
    );

    const failure = await ensureDeployed(SESSION, false).catch((e) => e);

    expect(failure).toBeInstanceOf(AccountNotDeployedError);
    expect(failure.reason).toBe('AccountsError internal 500');
    expect(failure.cause).toBeUndefined();
    expect(deployCalls()).toHaveLength(1);
  });
});
