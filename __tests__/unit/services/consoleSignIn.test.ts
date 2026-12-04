jest.mock('@/services/turnkey', () => ({
  getTurnkeyClient: jest.fn(() => ({})),
  getTurnkeyWalletAddress: jest.fn(
    async () => '0x00000000000000000000000000000000000000aa',
  ),
}));
const signMessage = jest.fn(async () => '0xsigned');
jest.mock('@/services/zerodev', () => ({
  getKernelAccount: jest.fn(async () => ({
    address: '0x00000000000000000000000000000000000000bb',
    signMessage,
  })),
}));
// The sign-in page's server actions: a renewal must not use them (the proxy
// answers them with a 401 on any other page once the cookie is gone).
jest.mock('@/actions/dimoAuth', () => ({
  getDimoChallenge: jest.fn(),
  getDimoToken: jest.fn(),
}));
jest.mock('@/actions/user', () => ({ saveToken: jest.fn() }));
jest.mock('@/app/sign-up/actions', () => ({
  createNewUser: jest.fn(),
  completeUserData: jest.fn(),
}));
jest.mock('@/config/turnkey', () => ({
  passkeyClient: { stampLogin: jest.fn(), createReadWriteSession: jest.fn() },
}));
jest.mock('@/services/emailCodeSession', () => ({
  requestCode: jest.fn(),
  credentialForCode: jest.fn(),
  codeSignIn: jest.fn(),
}));

import { getDimoChallenge, getDimoToken } from '@/actions/dimoAuth';
import { saveToken } from '@/actions/user';
import { completeUserData, createNewUser } from '@/app/sign-up/actions';
import { passkeyClient } from '@/config/turnkey';
import {
  emailCodeCredential,
  emailCodeSignIn,
  passkeyCredential,
  renewConsoleSession,
  sendEmailCode,
  SignedInElsewhereError,
  signOutOnServer,
  storeConsoleSession,
} from '@/services/consoleSignIn';
import { codeSignIn, credentialForCode, requestCode } from '@/services/emailCodeSession';
import { SESSION_KEY } from '@/utils/globalAccountSession';
import { decryptCredentialBundle, getPublicKey } from '@turnkey/crypto';
import { uint8ArrayFromHexString, uint8ArrayToHexString } from '@turnkey/encoding';

const ACCOUNT = { email: 'sam@harness.dev', subOrganizationId: 'sub-sam' };
const CREDENTIAL = {
  credentialBundle: 'bundle-new',
  privateKey: 'key-new',
  sessionSeconds: 1800,
  expiry: 1_900_000_000,
  session: 'tk.session.jwt',
};
const storeSessionFor = (subOrganizationId: string) =>
  localStorage.setItem(
    SESSION_KEY,
    JSON.stringify({
      email: 'sam@harness.dev',
      role: 'owner',
      subOrganizationId,
      token: 'bundle-old',
      eKey: 'key-old',
      expiry: 1,
    }),
  );
const stored = () => JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null');

const realFetch = global.fetch;
afterAll(() => {
  global.fetch = realFetch;
});
const fetchMock = jest.fn();
const answer = (body: unknown, ok = true) => ({
  ok,
  status: ok ? 200 : 502,
  json: async () => body,
});
// POST /api/auth/session names the cookie it set, for taking it back.
const COOKIE = 'f'.repeat(64);

const stampLogin = passkeyClient.stampLogin as jest.Mock;
const nowS = () => Math.floor(Date.now() / 1000);
const compressedPublicKey = (privateKey: string) =>
  uint8ArrayToHexString(getPublicKey(uint8ArrayFromHexString(privateKey), true));

describe('passkeyCredential', () => {
  it("opens the session with one passkey stamp of STAMP_LOGIN, for a key of the console's own", async () => {
    stampLogin.mockResolvedValue({ session: 'session-token' });

    const credential = await passkeyCredential('sub-sam');

    expect(stampLogin).toHaveBeenCalledTimes(1);
    expect(stampLogin).toHaveBeenCalledWith({
      organizationId: 'sub-sam',
      // Compressed: the form the stamper signs with, and Turnkey keeps API keys in.
      publicKey: expect.stringMatching(/^0[23][0-9a-f]{64}$/),
      expirationSeconds: '1800',
      invalidateExisting: false,
    });
    // The stored credential opens to the key Turnkey made the session's API key.
    const [{ publicKey }] = stampLogin.mock.calls[0];
    const sessionKey = decryptCredentialBundle(
      credential!.credentialBundle,
      credential!.privateKey,
    );
    expect(compressedPublicKey(sessionKey)).toBe(publicKey);
  });

  it('lasts 30 minutes, counted from before the prompt', async () => {
    const before = nowS();
    stampLogin.mockResolvedValue({ session: 'session-token' });

    const credential = await passkeyCredential('sub-sam');

    expect(credential!.sessionSeconds).toBe(1800);
    expect(credential!.expiry).toBeGreaterThanOrEqual(before + 1800);
    expect(credential!.expiry).toBeLessThanOrEqual(nowS() + 1801);
  });

  it("never asks for Turnkey's legacy read-write session", async () => {
    stampLogin.mockResolvedValue({ session: 'session-token' });
    await passkeyCredential('sub-sam');
    expect(passkeyClient.createReadWriteSession).not.toHaveBeenCalled();
  });

  it('answers null when Turnkey gives no session', async () => {
    stampLogin.mockResolvedValue({ session: '' });
    await expect(passkeyCredential('sub-sam')).resolves.toBeNull();
  });
});

describe('email codes', () => {
  it("sends the code through accounts' v2 route and hands back its handle", async () => {
    (requestCode as jest.Mock).mockResolvedValue('handle-1');

    await expect(sendEmailCode('sam@harness.dev')).resolves.toBe('handle-1');
    expect(requestCode).toHaveBeenCalledWith('sam@harness.dev');
  });

  it('opens the session the code for that handle opens', async () => {
    (credentialForCode as jest.Mock).mockResolvedValue(CREDENTIAL);

    await expect(
      emailCodeCredential({ email: 'sam@harness.dev', otpId: 'handle-1', otp: '123456' }),
    ).resolves.toBe(CREDENTIAL);
    expect(credentialForCode).toHaveBeenCalledWith({
      email: 'sam@harness.dev',
      codeHandle: 'handle-1',
      code: '123456',
    });
  });

  it('answers null for a code accounts refused', async () => {
    (credentialForCode as jest.Mock).mockResolvedValue(null);
    await expect(
      emailCodeCredential({ email: 'sam@harness.dev', otpId: 'handle-1', otp: '000000' }),
    ).resolves.toBeNull();
  });

  // The v1 lookup hides an account that moved to accounts v2: the code's
  // sign-in names it instead.
  it('also names the account the code signed in to', async () => {
    const account = {
      subOrganizationId: 'sub-moved',
      walletAddress: '0x00000000000000000000000000000000000000cc',
      did: 'did:dimo:moved',
      hasPasskey: true,
      credentialIds: ['cred-1'],
    };
    (codeSignIn as jest.Mock).mockResolvedValue({
      credential: CREDENTIAL,
      did: 'did:dimo:moved',
      account,
    });

    await expect(
      emailCodeSignIn({ email: 'sam@harness.dev', otpId: 'handle-1', otp: '123456' }),
    ).resolves.toEqual({ credential: CREDENTIAL, account });
    expect(codeSignIn).toHaveBeenCalledWith({
      email: 'sam@harness.dev',
      codeHandle: 'handle-1',
      code: '123456',
    });
  });

  it('answers null for a code accounts refused, naming no account', async () => {
    (codeSignIn as jest.Mock).mockResolvedValue(null);
    await expect(
      emailCodeSignIn({ email: 'sam@harness.dev', otpId: 'handle-1', otp: '000000' }),
    ).resolves.toBeNull();
  });
});

describe('storeConsoleSession', () => {
  beforeEach(() => localStorage.clear());

  it('stores a v1 account as before: the cookie, then the session', async () => {
    await storeConsoleSession({
      account: ACCOUNT,
      credential: CREDENTIAL,
      accessToken: 'dimo-token',
    });

    // The sign-in's JWT goes to the server for its session check (GET /v2/me).
    expect(saveToken).toHaveBeenCalledWith('dimo-token', 1800, 'tk.session.jwt');
    expect(stored()).toEqual({
      email: ACCOUNT.email,
      role: 'owner',
      subOrganizationId: ACCOUNT.subOrganizationId,
      token: 'bundle-new',
      expiry: 1_900_000_000,
      eKey: 'key-new',
    });
  });

  // The server's check reads GET /v2/me, which finds every account: no mark.
  it('sends the server no moved-account mark', async () => {
    await storeConsoleSession({
      account: { ...ACCOUNT, did: 'did:dimo:moved', hasPasskey: true },
      credential: CREDENTIAL,
      accessToken: 'dimo-token',
    });

    expect(saveToken).toHaveBeenCalledWith('dimo-token', 1800, 'tk.session.jwt');
    expect(stored()).toEqual({
      email: ACCOUNT.email,
      role: 'owner',
      subOrganizationId: ACCOUNT.subOrganizationId,
      token: 'bundle-new',
      expiry: 1_900_000_000,
      eKey: 'key-new',
      did: 'did:dimo:moved',
      hasPasskey: true,
    });
  });
});

describe('renewConsoleSession', () => {
  beforeEach(() => {
    localStorage.clear();
    storeSessionFor(ACCOUNT.subOrganizationId);
    global.fetch = fetchMock as unknown as typeof fetch;
    fetchMock.mockImplementation(async (path: string) =>
      path === '/api/auth/challenge'
        ? answer({ challenge: 'sign me', state: 'state-1' })
        : answer({ ok: true, cookie: COOKIE }),
    );
  });

  it("signs DIMO's challenge through /api/auth and stores the new session for the same account", async () => {
    await expect(
      renewConsoleSession({ account: ACCOUNT, credential: CREDENTIAL }),
    ).resolves.toBe(true);

    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/auth/challenge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address: '0x00000000000000000000000000000000000000bb' }),
      signal: expect.any(AbortSignal),
    });
    expect(signMessage).toHaveBeenCalledWith({ message: 'sign me' });
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        state: 'state-1',
        signedChallenge: '0xsigned',
        sessionSeconds: 1800,
        accountSession: 'tk.session.jwt',
      }),
      signal: expect.any(AbortSignal),
    });
    expect(stored()).toEqual({
      email: ACCOUNT.email,
      role: 'owner',
      subOrganizationId: ACCOUNT.subOrganizationId,
      token: 'bundle-new',
      expiry: 1_900_000_000,
      eKey: 'key-new',
    });
  });

  // The server's check reads GET /v2/me, which finds every account: no mark.
  it('sends no moved-account mark for an account that moved to accounts v2', async () => {
    const moved = { ...ACCOUNT, did: 'did:dimo:moved', hasPasskey: false };
    await expect(
      renewConsoleSession({ account: moved, credential: CREDENTIAL }),
    ).resolves.toBe(true);

    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        state: 'state-1',
        signedChallenge: '0xsigned',
        sessionSeconds: 1800,
        accountSession: 'tk.session.jwt',
      }),
      signal: expect.any(AbortSignal),
    });
    expect(stored()).toMatchObject({
      subOrganizationId: ACCOUNT.subOrganizationId,
      did: 'did:dimo:moved',
      hasPasskey: false,
    });
  });

  it("uses none of the sign-in page's server actions and leaves the account as it is", async () => {
    await renewConsoleSession({ account: ACCOUNT, credential: CREDENTIAL });
    expect(getDimoChallenge).not.toHaveBeenCalled();
    expect(getDimoToken).not.toHaveBeenCalled();
    expect(saveToken).not.toHaveBeenCalled();
    expect(createNewUser).not.toHaveBeenCalled();
    expect(completeUserData).not.toHaveBeenCalled();
  });

  it('writes nothing, and asks for no cookie, once another account signed in meanwhile', async () => {
    signMessage.mockImplementationOnce(async () => {
      storeSessionFor('sub-someone-else');
      return '0xsigned';
    });
    await expect(
      renewConsoleSession({ account: ACCOUNT, credential: CREDENTIAL }),
    ).resolves.toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(stored().subOrganizationId).toBe('sub-someone-else');
  });

  it('takes the cookie back when another tab signed out while it was set', async () => {
    fetchMock.mockImplementation(async (path: string, init: { method: string }) => {
      if (path === '/api/auth/challenge')
        return answer({ challenge: 'sign me', state: 's' });
      if (init.method === 'POST') localStorage.removeItem(SESSION_KEY);
      return answer({ ok: true, cookie: COOKIE });
    });
    await expect(
      renewConsoleSession({ account: ACCOUNT, credential: CREDENTIAL }),
    ).resolves.toBe(false);
    expect(stored()).toBeNull();
    // That exact cookie, not any of the wallet's: one another sign-in of the
    // same account set since stays.
    expect(fetchMock).toHaveBeenLastCalledWith('/api/auth/session', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cookie: COOKIE }),
      signal: expect.any(AbortSignal),
    });
  });

  it('asks for no cookie once the dialog closed', async () => {
    const closing = new AbortController();
    signMessage.mockImplementationOnce(async () => {
      closing.abort();
      return '0xsigned';
    });
    await expect(
      renewConsoleSession({
        account: ACCOUNT,
        credential: CREDENTIAL,
        signal: closing.signal,
      }),
    ).resolves.toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(stored().token).toBe('bundle-old');
  });

  it('gives the cookie only the time the key has left', async () => {
    const left = { ...CREDENTIAL, expiry: Math.floor(Date.now() / 1000) + 600 };
    await renewConsoleSession({ account: ACCOUNT, credential: left });
    const [, init] = fetchMock.mock.calls[1];
    expect(JSON.parse(init.body).sessionSeconds).toBeGreaterThan(590);
    expect(JSON.parse(init.body).sessionSeconds).toBeLessThanOrEqual(600);
  });

  it('counts the time left when it asks for the cookie, after the slow steps', async () => {
    const start = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(start);
    const left = { ...CREDENTIAL, expiry: Math.floor(start / 1000) + 600 };
    signMessage.mockImplementationOnce(async () => {
      // Signing took 15 seconds.
      clock.mockReturnValue(start + 15_000);
      return '0xsigned';
    });
    try {
      await renewConsoleSession({ account: ACCOUNT, credential: left });
    } finally {
      clock.mockRestore();
    }
    const [, init] = fetchMock.mock.calls[1];
    expect(JSON.parse(init.body).sessionSeconds).toBeLessThanOrEqual(585);
  });

  const cookieHeldElsewhere = () =>
    fetchMock.mockImplementation(async (path: string) =>
      path === '/api/auth/challenge'
        ? answer({ challenge: 'sign me', state: 's' })
        : { ok: false, status: 409, json: async () => ({ code: 'SIGNED_IN_ELSEWHERE' }) },
    );

  it('stops, writing and taking back nothing, when the account that holds the cookie signed in meanwhile', async () => {
    fetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/auth/challenge')
        return answer({ challenge: 'sign me', state: 's' });
      // That account's sign-in stored its shared session too.
      storeSessionFor('sub-someone-else');
      return { ok: false, status: 409, json: async () => ({}) };
    });
    await expect(
      renewConsoleSession({ account: ACCOUNT, credential: CREDENTIAL }),
    ).resolves.toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(stored().subOrganizationId).toBe('sub-someone-else');
  });

  it("says so when another account holds the cookie while the shared session is still this one's", async () => {
    cookieHeldElsewhere();
    await expect(
      renewConsoleSession({ account: ACCOUNT, credential: CREDENTIAL }),
    ).rejects.toBeInstanceOf(SignedInElsewhereError);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(stored().token).toBe('bundle-old');
  });

  it('sends its first request already stopped when the dialog closed before it', async () => {
    const closing = new AbortController();
    closing.abort();
    await renewConsoleSession({
      account: ACCOUNT,
      credential: CREDENTIAL,
      signal: closing.signal,
    }).catch(() => undefined);
    const [, init] = fetchMock.mock.calls[0];
    expect(init.signal.aborted).toBe(true);
  });

  it('fails, writing nothing, when a route fails', async () => {
    fetchMock.mockImplementation(async (path: string) =>
      path === '/api/auth/challenge'
        ? answer({ challenge: 'sign me', state: 's' })
        : answer({ message: 'Could not sign in' }, false),
    );
    await expect(
      renewConsoleSession({ account: ACCOUNT, credential: CREDENTIAL }),
    ).rejects.toThrow('POST /api/auth/session failed with 502');
    expect(stored().token).toBe('bundle-old');
  });
});

describe('signOutOnServer', () => {
  beforeEach(() => {
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  it('runs the full sign-out on the server', async () => {
    fetchMock.mockResolvedValue(answer({ ok: true }));
    await signOutOnServer();
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/signout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      signal: expect.any(AbortSignal),
    });
  });

  it('throws when the server refused it', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 403, json: async () => ({}) });
    await expect(signOutOnServer()).rejects.toThrow(
      'POST /api/auth/signout failed with 403',
    );
  });
});
