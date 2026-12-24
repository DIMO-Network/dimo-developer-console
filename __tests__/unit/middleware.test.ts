/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server';
import { AxiosError } from 'axios';

const cookieJar: Record<string, string> = {};

jest.mock('jose', () => ({ createRemoteJWKSet: jest.fn(), jwtVerify: jest.fn() }));
jest.mock('@sentry/nextjs', () => ({
  captureException: jest.fn(),
  captureMessage: jest.fn(),
  flush: jest.fn(async () => true),
  wrapMiddlewareWithSentry: (handler: unknown) => handler,
}));
jest.mock('@/services/dimoDevAPI', () => ({
  cookieName: 'session-token',
  getCookie: jest.fn(async (name: string) => cookieJar[name] ?? ''),
}));
jest.mock('@/services/user', () => ({ getUserByToken: jest.fn() }));
jest.mock('@/utils/middlewareUtils', () => ({
  ...jest.requireActual('@/utils/middlewareUtils'),
  decodeJwtToken: jest.fn(),
}));

import { config, proxy } from '@/proxy';
import * as Sentry from '@sentry/nextjs';
import { getUserByToken } from '@/services/user';
import {
  decodeJwtToken,
  SESSION_VERDICT_COOKIE,
  sessionVerdictFor,
} from '@/utils/middlewareUtils';

const TOKEN = 'header.payload.signature';
// The httpOnly cookie that holds the Turnkey session JWT, for GET /v2/me.
const ACCOUNT_COOKIE = 'account-session';
const ACCOUNT_SESSION = 'tk.session.jwt';
// A session as a sign-in leaves it: the DIMO token and the account session.
const signedIn = (extra: Record<string, string> = {}) => ({
  'session-token': TOKEN,
  [ACCOUNT_COOKIE]: ACCOUNT_SESSION,
  ...extra,
});
const compliantUser = {
  email: 'dev@dimo.test',
  name: 'Dev',
  team: { id: 't1' },
  role: 'OWNER',
};
const ACCOUNTS = 'https://accounts.test';
// accounts' GET /api/v2/me answer.
const me = {
  did: null,
  email: 'dev@dimo.test',
  emailVerified: true,
  subOrganizationId: 'sub-1',
  walletAddress: '0x00000000000000000000000000000000000000aa',
  smartAccount: null,
  hasPasskey: true,
  credentialIds: [],
  hasPhone: false,
};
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
const meCalls = () =>
  fetchMock.mock.calls.filter(([url]) => String(url) === `${ACCOUNTS}/api/v2/me`);
type CookieJar = {
  cookies: { get: (n: string) => { value: string; expires?: Date } | undefined };
};
const cleared = (res: Response, name: string) => {
  const cookie = (res as unknown as CookieJar).cookies.get(name);
  return cookie?.value === '' && cookie.expires?.getTime() === 0;
};

const request = (
  path: string,
  cookies: Record<string, string> = {},
  init: { method?: string; headers?: Record<string, string> } = {},
) => {
  Object.keys(cookieJar).forEach((k) => delete cookieJar[k]);
  Object.assign(cookieJar, cookies);
  const cookie = Object.entries(cookies)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
  return new NextRequest(`https://console.test${path}`, {
    method: init.method,
    headers: { ...(cookie ? { cookie } : {}), ...init.headers },
  });
};

const waitUntil = jest.fn();
const run = (req: NextRequest) =>
  proxy(req as unknown as Parameters<typeof proxy>[0], { waitUntil } as never);

const isPassThrough = (res: Response) => res.headers.get('x-middleware-next') === '1';

beforeEach(() => {
  (decodeJwtToken as jest.Mock).mockResolvedValue({ sub: 'user' });
  (getUserByToken as jest.Mock).mockResolvedValue(compliantUser);
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(answer(200, me));
});

describe('proxy without a session', () => {
  it('sends pages to sign in', async () => {
    const res = await run(request('/licenses'));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('https://console.test/sign-in');
  });

  // A 307 would replay the POST at /sign-in, where the proxy lets it through
  // and console-api answers 401 (reported as `POST /sign-in`).
  it('answers a server action without a session with 401 instead of replaying it at sign-in', async () => {
    const res = await run(
      request(
        '/connections',
        {},
        { method: 'POST', headers: { 'next-action': 'abc123' } },
      ),
    );
    expect(res.status).toBe(401);
    expect(res.headers.get('location')).toBeNull();
    await expect(res.json()).resolves.toEqual({
      error: 'Your session has expired',
      code: 'SESSION_EXPIRED',
      message: 'Unauthorized Access',
    });
  });

  it('clears the session cookies when it refuses an action for an invalid token', async () => {
    (decodeJwtToken as jest.Mock).mockRejectedValue(
      Object.assign(new Error('"exp" claim timestamp check failed'), {
        code: 'ERR_JWT_EXPIRED',
      }),
    );
    const res = await run(
      request('/connections', signedIn({ [SESSION_VERDICT_COOKIE]: 'v' }), {
        method: 'POST',
        headers: { 'next-action': 'abc123' },
      }),
    );
    expect(res.status).toBe(401);
    const cookies = (
      res as unknown as {
        cookies: { get: (n: string) => { value: string; expires?: Date } | undefined };
      }
    ).cookies;
    for (const name of ['session-token', ACCOUNT_COOKIE, SESSION_VERDICT_COOKIE]) {
      const cookie = cookies.get(name);
      expect(cookie?.value).toBe('');
      expect(cookie?.expires?.getTime()).toBe(0);
    }
  });

  // An action that left with no cookie and is answered late must not delete the
  // cookie a session-expired dialog set since (/api/auth/session).
  it('deletes no session cookie it was not sent when it refuses an action', async () => {
    const res = await run(
      request(
        '/connections',
        {},
        { method: 'POST', headers: { 'next-action': 'abc123' } },
      ),
    );
    expect(res.status).toBe(401);
    const cookies = (
      res as unknown as {
        cookies: { get: (n: string) => { value: string } | undefined };
      }
    ).cookies;
    expect(cookies.get('session-token')).toBeUndefined();
    expect(cookies.get(ACCOUNT_COOKIE)).toBeUndefined();
  });

  // A key set that could not be fetched says nothing about the token: a brief JWKS
  // outage must not sign everyone out.
  it('keeps the session cookies when it refuses an action because the key set is down', async () => {
    (decodeJwtToken as jest.Mock).mockRejectedValue(new TypeError('fetch failed'));
    const res = await run(
      request(
        '/connections',
        { 'session-token': TOKEN, [SESSION_VERDICT_COOKIE]: 'v' },
        { method: 'POST', headers: { 'next-action': 'abc123' } },
      ),
    );
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toMatchObject({ code: 'SESSION_EXPIRED' });
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('lets a server action on the sign-in page run without a session', async () => {
    const res = await run(
      request('/sign-in', {}, { method: 'POST', headers: { 'next-action': 'abc123' } }),
    );
    expect(isPassThrough(res)).toBe(true);
    expect(res.status).not.toBe(401);
    expect(res.headers.get('location')).toBeNull();
  });

  // These steps save to an account that already exists: without its session the
  // form can be filled in but never saved.
  it.each(['build-for', 'company-information'])(
    'sends the %s sign-up step to sign in, saying the session expired',
    async (flow) => {
      const res = await run(request(`/sign-up?flow=${flow}`));
      expect(res.status).toBe(307);
      expect(res.headers.get('location')).toBe(
        'https://console.test/sign-in?error=expired',
      );
    },
  );

  it.each(['/sign-up', '/sign-up?flow=wallet-creation', '/sign-in?flow=build-for'])(
    'shows %s, which needs no session',
    async (path) => {
      expect(isPassThrough(await run(request(path)))).toBe(true);
    },
  );

  it('lets a server action on a sign-up step run rather than replaying it at sign-in', async () => {
    const res = await run(
      request(
        '/sign-up?flow=build-for',
        {},
        { method: 'POST', headers: { 'next-action': 'abc123' } },
      ),
    );
    expect(isPassThrough(res)).toBe(true);
  });

  it('answers protected API calls with 401', async () => {
    const res = await run(request('/api/webhook'));
    expect(res.status).toBe(401);
  });

  // The vehicle page reads `code` to say the session ended; older readers
  // still read `message`.
  it('tells API callers the session has expired, and keeps message', async () => {
    const res = await run(request('/api/data/telemetry'));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({
      error: 'Your session has expired',
      code: 'SESSION_EXPIRED',
      message: 'Unauthorized Access',
    });
  });

  it('treats an expired token as signed out instead of failing', async () => {
    (decodeJwtToken as jest.Mock).mockRejectedValue(
      Object.assign(new Error('"exp" claim timestamp check failed'), {
        code: 'ERR_JWT_EXPIRED',
      }),
    );
    const res = await run(request('/licenses', { 'session-token': TOKEN }));
    expect(res.headers.get('location')).toBe('https://console.test/sign-in');
    expect(getUserByToken).not.toHaveBeenCalled();
  });
});

describe('proxy with a session', () => {
  it('checks onboarding once, then remembers the verdict for this token', async () => {
    const res = await run(request('/licenses', signedIn()));
    expect(isPassThrough(res)).toBe(true);
    expect(getUserByToken).toHaveBeenCalledTimes(1);
    expect(meCalls()).toHaveLength(1);
    const set = (
      res as unknown as {
        cookies: {
          get: (n: string) => { value: string; maxAge: number; httpOnly: boolean };
        };
      }
    ).cookies.get(SESSION_VERDICT_COOKIE);
    expect(set.value).toBe(await sessionVerdictFor(TOKEN));
    expect(set.httpOnly).toBe(true);
    expect(set.maxAge).toBe(15 * 60);
  });

  it('skips both lookups when the verdict matches the token', async () => {
    const verdict = await sessionVerdictFor(TOKEN);
    const res = await run(
      request('/licenses', signedIn({ [SESSION_VERDICT_COOKIE]: verdict })),
    );
    expect(isPassThrough(res)).toBe(true);
    expect(getUserByToken).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('still sends a remembered session away from the sign-in page', async () => {
    const verdict = await sessionVerdictFor(TOKEN);
    const res = await run(
      request('/sign-in', { 'session-token': TOKEN, [SESSION_VERDICT_COOKIE]: verdict }),
    );
    expect(res.headers.get('location')).toBe('https://console.test/app');
    expect(getUserByToken).not.toHaveBeenCalled();
  });

  it('ignores a verdict issued for another token', async () => {
    const verdict = await sessionVerdictFor('another.session.token');
    await run(request('/licenses', signedIn({ [SESSION_VERDICT_COOKIE]: verdict })));
    expect(getUserByToken).toHaveBeenCalledTimes(1);
  });

  it('lets a verified session reach the data proxy without the onboarding check', async () => {
    const res = await run(request('/api/data/telemetry', { 'session-token': TOKEN }));
    expect(isPassThrough(res)).toBe(true);
    expect(getUserByToken).not.toHaveBeenCalled();
  });

  it('refuses the data proxy to a token that does not verify', async () => {
    (decodeJwtToken as jest.Mock).mockRejectedValue(
      Object.assign(new Error('unsupported "crit" header'), {
        code: 'ERR_JOSE_NOT_SUPPORTED',
      }),
    );
    const res = await run(request('/api/data/telemetry', { 'session-token': TOKEN }));
    expect(res.status).toBe(401);
  });

  it('sends an unfinished account to its onboarding step and remembers nothing', async () => {
    (getUserByToken as jest.Mock).mockResolvedValue({ ...compliantUser, team: null });
    const res = await run(request('/licenses', signedIn()));
    expect(res.headers.get('location')).toBe(
      'https://console.test/sign-up?flow=build-for',
    );
    expect(res.headers.get('set-cookie') ?? '').not.toContain(SESSION_VERDICT_COOKIE);
  });

  it('lets an unfinished account through while it is on an onboarding flow', async () => {
    (getUserByToken as jest.Mock).mockResolvedValue({ ...compliantUser, team: null });
    const res = await run(request('/sign-up?flow=build-for', signedIn()));
    expect(isPassThrough(res)).toBe(true);
  });

  it('turns a failed lookup into the error redirect rather than an unhandled rejection', async () => {
    (getUserByToken as jest.Mock).mockRejectedValue(new AxiosError('Network Error'));
    const res = await run(request('/licenses', signedIn()));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toMatch(/app\?error=true$/);
  });

  it('the session check reads getMe, and the moved-account cookie is gone', async () => {
    const res = await run(request('/licenses', signedIn()));
    expect(isPassThrough(res)).toBe(true);
    expect(meCalls()).toHaveLength(1);
    const [, init] = meCalls()[0];
    expect(new Headers(init.headers).get('authorization')).toBe(
      `Bearer ${ACCOUNT_SESSION}`,
    );
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).includes('/api/account/')),
    ).toBe(false);
    // The section-4 mark no longer lets a session in.
    const marked = await sessionVerdictFor(TOKEN);
    const before = await run(
      request('/licenses', { 'session-token': TOKEN, 'session-account-moved': marked }),
    );
    expect(before.headers.get('location')).toBe('https://console.test/sign-in');
  });

  // A session from before the console moved to accounts v2 has no account
  // session: it ends, once, and the person signs in again. Its cookies go with
  // the answer, so a sign-in page doesn't send it back to /sign-in forever.
  describe('without an account session (from before the update)', () => {
    it('sends a page to sign in and clears the session cookies', async () => {
      const res = await run(
        request('/licenses', { 'session-token': TOKEN, [SESSION_VERDICT_COOKIE]: 'old' }),
      );
      expect(res.headers.get('location')).toBe('https://console.test/sign-in');
      expect(cleared(res, 'session-token')).toBe(true);
      expect(cleared(res, SESSION_VERDICT_COOKIE)).toBe(true);
      expect(getUserByToken).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('shows the sign-in page instead of redirecting it to itself', async () => {
      const res = await run(request('/sign-in', { 'session-token': TOKEN }));
      expect(isPassThrough(res)).toBe(true);
      expect(res.headers.get('location')).toBeNull();
      expect(cleared(res, 'session-token')).toBe(true);
    });

    it('answers an API call or a server action with 401', async () => {
      const api = await run(request('/api/webhook', { 'session-token': TOKEN }));
      expect(api.status).toBe(401);
      const action = await run(
        request(
          '/connections',
          { 'session-token': TOKEN },
          { method: 'POST', headers: { 'next-action': 'abc123' } },
        ),
      );
      expect(action.status).toBe(401);
      expect(cleared(action, 'session-token')).toBe(true);
    });
  });

  it.each([401])(
    'ends a session whose account session accounts refuses (%i), clearing it',
    async (status) => {
      fetchMock.mockResolvedValue(answer(status, { error: { code: 'unauthenticated' } }));
      const res = await run(request('/licenses', signedIn()));
      expect(res.headers.get('location')).toBe('https://console.test/sign-in');
      for (const name of ['session-token', ACCOUNT_COOKIE, SESSION_VERDICT_COOKIE]) {
        expect(cleared(res, name)).toBe(true);
      }
    },
  );

  // /v2/me never answers 404: accounts is rolled back or not deployed yet, an
  // outage that keeps every signed-in user's session.
  it('keeps the session when accounts answers 404, taking the error path', async () => {
    fetchMock.mockResolvedValue(answer(404, { error: { code: 'not_found' } }));
    const res = await run(request('/licenses', signedIn()));
    // The error path, not the sign-in page an ended session is sent to.
    expect(res.headers.get('location')).toMatch(/app\?error=true$/);
  });

  it('gives up on the account lookup after 25 seconds, as Edge did', async () => {
    const timeout = jest.spyOn(AbortSignal, 'timeout');
    await run(request('/licenses', signedIn()));
    expect(timeout).toHaveBeenCalledWith(25_000);
    timeout.mockRestore();
  });

  it('stays alive until Sentry has sent what it captured', async () => {
    (getUserByToken as jest.Mock).mockRejectedValue(new AxiosError('Network Error'));
    await run(request('/licenses', signedIn()));
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    expect(Sentry.flush).toHaveBeenCalledWith(2000);
    expect(waitUntil).toHaveBeenCalledWith(expect.any(Promise));
  });
});

describe('proxy never lets an unverified token through', () => {
  const post = (path: string, cookies: Record<string, string>) => {
    Object.keys(cookieJar).forEach((k) => delete cookieJar[k]);
    Object.assign(cookieJar, cookies);
    const cookie = Object.entries(cookies)
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
    return new NextRequest(`https://console.test${path}`, {
      method: 'POST',
      headers: { cookie },
    });
  };

  // jose throws ERR_JOSE_NOT_SUPPORTED for a forged token with an unknown
  // "crit" header; with ?error= set, the error branch lets requests continue.
  it('rejects a forged token that makes verification throw an unexpected error', async () => {
    (decodeJwtToken as jest.Mock).mockRejectedValue(
      Object.assign(new Error('Extension Header Parameter "x" is not recognized'), {
        code: 'ERR_JOSE_NOT_SUPPORTED',
      }),
    );
    const res = await run(post('/api/webhook?error=1', { 'session-token': TOKEN }));
    expect(res.status).toBe(401);
    expect(isPassThrough(res)).toBe(false);
  });

  it('does not report a crafted token to Sentry, only a key set it could not check', async () => {
    (decodeJwtToken as jest.Mock).mockRejectedValue(
      Object.assign(new Error('crit'), { code: 'ERR_JOSE_NOT_SUPPORTED' }),
    );
    await run(request('/licenses', { 'session-token': TOKEN }));
    expect(Sentry.captureException).not.toHaveBeenCalled();

    (decodeJwtToken as jest.Mock).mockRejectedValue(new TypeError('fetch failed'));
    await run(request('/licenses', { 'session-token': TOKEN }));
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });

  it('treats a key set outage as signed out, not as a pass', async () => {
    (decodeJwtToken as jest.Mock).mockRejectedValue(new Error('fetch failed'));
    const page = await run(request('/licenses?error=1', { 'session-token': TOKEN }));
    expect(page.headers.get('location')).toMatch(/\/sign-in(\?|$)/);
    const api = await run(post('/api/webhook?error=1', { 'session-token': TOKEN }));
    expect(api.status).toBe(401);
  });

  // The account-session cookie is the browser's to write. One no header can
  // carry (a newline, a character outside Latin-1) must end the session, not
  // fail the lookup into the ?error= pass below.
  it.each([
    ['a newline', 'tk.session%0Ajwt'],
    ['a character outside Latin-1', 'tk.session.jwt%E2%82%AC'],
  ])(
    'ends a session whose account-session cookie has %s, even on an ?error= page',
    async (_name, cookie) => {
      const res = await run(
        request('/app?error=true', signedIn({ [ACCOUNT_COOKIE]: cookie })),
      );
      expect(isPassThrough(res)).toBe(false);
      expect(res.headers.get('location')).toBe('https://console.test/sign-in');
      expect(cleared(res, ACCOUNT_COOKIE)).toBe(true);
      expect(cleared(res, 'session-token')).toBe(true);
      expect(meCalls()).toHaveLength(0);
    },
  );

  it('still lets a verified session past a failed lookup on an ?error= page', async () => {
    (getUserByToken as jest.Mock).mockRejectedValue(new AxiosError('Network Error'));
    const res = await run(request('/app?error=true', signedIn()));
    expect(isPassThrough(res)).toBe(true);
  });
});

describe('proxy matcher', () => {
  const runsOn = (path: string) =>
    config.matcher.some((m) => new RegExp(`^${m}$`).test(path));

  it('skips the app icon and static assets', () => {
    expect(runsOn('/icon.png')).toBe(false);
    expect(runsOn('/icon.pngs/anything')).toBe(true);
    expect(runsOn('/_next/static/chunks/main.js')).toBe(false);
  });

  // A session-expired dialog signs in again through these with no cookie; the
  // routes check the origin themselves.
  it('skips /api/auth/, and only it', () => {
    expect(runsOn('/api/auth/challenge')).toBe(false);
    expect(runsOn('/api/auth/session')).toBe(false);
    expect(runsOn('/api/auth/signout')).toBe(false);
    expect(runsOn('/api/authorizations')).toBe(true);
    expect(runsOn('/api/me')).toBe(true);
    expect(runsOn('/api/teams')).toBe(true);
  });

  it('runs on routes whose last segment looks like a file name', () => {
    expect(runsOn('/api/templates/toyota.png')).toBe(true);
    expect(runsOn('/api/webhook')).toBe(true);
    expect(runsOn('/license/1/details')).toBe(true);
  });
});
