/**
 * @jest-environment node
 */
const remove = jest.fn();
const set = jest.fn();
jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({ delete: remove, set })),
}));
// middlewareUtils (SESSION_VERDICT_COOKIE) imports jose (ESM) at load time.
jest.mock('jose', () => ({ createRemoteJWKSet: jest.fn(), jwtVerify: jest.fn() }));
jest.mock('@/utils/middlewareUtils', () => ({
  ...jest.requireActual('@/utils/middlewareUtils'),
  decodeJwtToken: jest.fn(),
}));
jest.mock('@/services/sessionCheck', () => ({ checkSession: jest.fn() }));
import config from '@/config';
import { endSession, saveToken, signOut } from '@/actions/user';
import { checkSession } from '@/services/sessionCheck';
import { decodeJwtToken, sessionVerdictFor } from '@/utils/middlewareUtils';

// Turnkey's session JWT from the sign-in, for the proxy's GET /v2/me.
const ACCOUNT_SESSION = 'tk.session.jwt';

describe('signOut (contracts C4)', () => {
  beforeEach(() => remove.mockClear());

  it('deletes the session, its account session and verdict, the active team and a pending invite', async () => {
    await signOut();
    expect(remove.mock.calls.map(([name]) => name).sort()).toEqual([
      'account-session',
      'active_team',
      'invite_token',
      'session-token',
      'session-verdict',
    ]);
  });
});

describe('endSession', () => {
  beforeEach(() => remove.mockClear());

  it('ends an expired session but leaves the active team and a pending invite to the next sign-in', async () => {
    await endSession();
    expect(remove.mock.calls.map(([name]) => name).sort()).toEqual([
      'account-session',
      'session-token',
      'session-verdict',
    ]);
  });
});

describe('saveToken', () => {
  const verdictSet = () => set.mock.calls.find(([name]) => name === 'session-verdict');

  beforeEach(() => {
    set.mockClear();
    (decodeJwtToken as jest.Mock).mockResolvedValue({ sub: 'user' });
    (checkSession as jest.Mock).mockResolvedValue({ status: 'ok' });
  });

  it('keeps the session off cross-site requests and out of page scripts', async () => {
    await saveToken('jwt', 900, ACCOUNT_SESSION);
    expect(set).toHaveBeenCalledWith(
      'session-token',
      'jwt',
      expect.objectContaining({ httpOnly: true, sameSite: 'lax', path: '/' }),
    );
  });

  describe('the account session cookie', () => {
    const accountSet = () => set.mock.calls.find(([name]) => name === 'account-session');
    const sessionSet = () => set.mock.calls.find(([name]) => name === 'session-token');

    // httpOnly: never readable by page scripts. Lax: off cross-site POSTs, but
    // sent with the sign-in redirect, like the DIMO session it goes with. "/":
    // the proxy checks every path, so a narrower one would end sessions.
    it('holds the Turnkey session JWT out of page scripts, for as long as the session', async () => {
      await saveToken('jwt', 900, ACCOUNT_SESSION);
      expect(accountSet()).toEqual([
        'account-session',
        ACCOUNT_SESSION,
        { httpOnly: true, sameSite: 'lax', path: '/', secure: false, maxAge: 900 },
      ]);
      expect(accountSet()![2].maxAge).toBe(sessionSet()![2].maxAge);
    });

    it('is Secure outside localhost development', async () => {
      const local = config.frontendUrl;
      config.frontendUrl = 'https://console.dimo.org/';
      try {
        await saveToken('jwt', 1_800, ACCOUNT_SESSION);
      } finally {
        config.frontendUrl = local;
      }
      expect(accountSet()![2]).toMatchObject({ secure: true, maxAge: 1_800 });
      expect(sessionSet()![2]).toMatchObject({ secure: true, maxAge: 1_800 });
    });

    it('is required: without it no cookie is set', async () => {
      await expect(saveToken('jwt', 900, '')).rejects.toThrow();
      await expect(
        saveToken('jwt', 900, undefined as unknown as string),
      ).rejects.toThrow();
      expect(set).not.toHaveBeenCalled();
    });

    it('sets no cookie for an account that moved: that mark is gone', async () => {
      await saveToken('jwt', 900, ACCOUNT_SESSION);
      expect(set.mock.calls.map(([name]) => name)).not.toContain('session-account-moved');
    });
  });

  it('remembers a session that passes the proxy check, so the next pages skip it', async () => {
    // A 30-minute session; the verdict lasts the proxy's 15 minutes. The clock
    // stands still, so the whole 3 s budget reaches the lookups.
    const clock = jest.spyOn(Date, 'now').mockReturnValue(50_000);
    try {
      await saveToken('jwt', 1_800, ACCOUNT_SESSION);
    } finally {
      clock.mockRestore();
    }
    expect(checkSession).toHaveBeenCalledWith('jwt', ACCOUNT_SESSION, 3_000);
    expect(verdictSet()).toEqual([
      'session-verdict',
      await sessionVerdictFor('jwt'),
      expect.objectContaining({
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 900,
      }),
    ]);
  });

  it.each([
    [
      'an unfinished account',
      () =>
        (checkSession as jest.Mock).mockResolvedValue({
          status: 'unfinished',
          missingFlow: 'build-for',
        }),
    ],
    [
      'an ended session',
      () => (checkSession as jest.Mock).mockResolvedValue({ status: 'ended' }),
    ],
    [
      'a failed lookup',
      () => (checkSession as jest.Mock).mockRejectedValue(new Error('console-api down')),
    ],
    [
      'a token that does not verify',
      () => (decodeJwtToken as jest.Mock).mockRejectedValue(new Error('bad signature')),
    ],
  ])(
    'leaves %s to the proxy: the session is saved, nothing remembered',
    async (_, arrange) => {
      arrange();
      await saveToken('jwt', 900, ACCOUNT_SESSION);
      expect(set).toHaveBeenCalledWith('session-token', 'jwt', expect.anything());
      expect(verdictSet()).toBeUndefined();
    },
  );

  it('counts the token check against the same 3 seconds', async () => {
    let now = 50_000;
    const clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
    (decodeJwtToken as jest.Mock).mockImplementation(async () => {
      now += 2_500; // fetching the key set took 2.5 s
      return { sub: 'user' };
    });
    try {
      await saveToken('jwt', 1_800, ACCOUNT_SESSION);
      expect(checkSession).toHaveBeenCalledWith('jwt', ACCOUNT_SESSION, 500);
    } finally {
      clock.mockRestore();
    }
  });

  it('does not check an unverified token with console-api', async () => {
    (decodeJwtToken as jest.Mock).mockRejectedValue(new Error('bad signature'));
    await saveToken('jwt', 900, ACCOUNT_SESSION);
    expect(checkSession).not.toHaveBeenCalled();
  });

  it('gives the check 3 seconds, then signs in without it', async () => {
    jest.useFakeTimers();
    try {
      (checkSession as jest.Mock).mockReturnValue(new Promise(() => {}));
      const saved = saveToken('jwt', 900, ACCOUNT_SESSION);
      await jest.advanceTimersByTimeAsync(3_000);
      await saved;
      expect(set).toHaveBeenCalledWith('session-token', 'jwt', expect.anything());
      expect(verdictSet()).toBeUndefined();
    } finally {
      jest.useRealTimers();
    }
  });
});
