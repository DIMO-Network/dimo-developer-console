/**
 * @jest-environment node
 */
jest.mock('@dimo-network/transactions/accounts', () => ({
  ...jest.requireActual('@dimo-network/transactions/accounts'),
  loginWithEmail: jest.fn(),
}));

import {
  AccountsError,
  loginWithEmail,
  NetworkError,
} from '@dimo-network/transactions/accounts';
import { decryptCredentialBundle, generateP256KeyPair } from '@turnkey/crypto';
import {
  EmailCodeUnavailableError,
  TooManyCodeTriesError,
} from '@/services/emailCodeErrors';
import { codeSignIn, credentialForCode, requestCode } from '@/services/emailCodeSession';

const ACCOUNTS = 'https://accounts.test';
const EMAIL = 'sam@harness.dev';
const TARGET = '{"version":"v1.0.0","data":"enclave-signed-target"}';

// The clock every test reads. Each test starts a minute after the last, so a
// code an earlier test asked for is never one to reuse.
let clock = Date.now();
beforeEach(() => {
  clock += 60_000;
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
});
afterEach(() => jest.restoreAllMocks());

const nowS = () => Math.floor(Date.now() / 1000);
const b64url = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');
// Turnkey's session JWT: only `exp` is read.
const sessionToken = (exp: number) =>
  `${b64url({ alg: 'ES256' })}.${b64url({ exp, user_id: 'u-1' })}.sig`;

const answer = (status: number, body: unknown, headers: Record<string, string> = {}) => ({
  ok: status < 400,
  status,
  text: async () => JSON.stringify(body),
  headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
});
const sent = (codeId = 'code-1') => answer(200, { codeId, encryptionTarget: TARGET });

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

const login = loginWithEmail as jest.Mock;
const sentTo = () => fetchMock.mock.calls.map(([url]) => String(url));

const requestedHandle = async (codeId = 'code-1') => {
  fetchMock.mockResolvedValueOnce(sent(codeId));
  return requestCode(EMAIL);
};

describe('requestCode', () => {
  it("asks accounts' v2 email-codes route, where the console reaches accounts", async () => {
    await requestedHandle();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${ACCOUNTS}/api/v2/email-codes`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ email: EMAIL });
  });

  it('never calls the retired /api/auth/otp', async () => {
    await requestedHandle();
    expect(sentTo().some((url) => url.includes('/api/auth/otp'))).toBe(false);
  });

  // accounts answers a second send within 30 s with a decoy and sends nothing:
  // the code in the inbox would stop being the one the screen checks.
  it('reuses the code sent to the same email under 30 s ago, instead of asking again', async () => {
    const first = await requestedHandle('code-1');
    clock += 29_000;

    const again = await requestCode(' Sam@Harness.dev ');

    expect(again).toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('asks again once 30 s have passed', async () => {
    const first = await requestedHandle('code-1');
    clock += 30_000;

    const second = await requestedHandle('code-2');

    expect(second).not.toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('sends once for screens that ask at the same time', async () => {
    fetchMock.mockResolvedValueOnce(sent('code-1'));

    const [a, b] = await Promise.all([requestCode(EMAIL), requestCode(EMAIL)]);

    expect(a).toBe(b);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps nothing from a send that failed', async () => {
    fetchMock.mockResolvedValueOnce(answer(503, { error: { code: 'unavailable' } }));
    await expect(requestCode(EMAIL)).rejects.toBeInstanceOf(EmailCodeUnavailableError);

    await requestedHandle();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('says how long to wait when accounts says too many (429)', async () => {
    fetchMock.mockResolvedValueOnce(
      answer(429, { error: { code: 'rate_limited' } }, { 'retry-after': '120' }),
    );
    const refusal = requestCode(EMAIL);
    await expect(refusal).rejects.toBeInstanceOf(TooManyCodeTriesError);
    await expect(refusal).rejects.toMatchObject({ retryAfterSeconds: 120 });
  });

  it.each([404, 503])("says codes can't be sent now (%i)", async (status) => {
    fetchMock.mockResolvedValueOnce(answer(status, {}));
    await expect(requestCode(EMAIL)).rejects.toBeInstanceOf(EmailCodeUnavailableError);
  });
});

const session = generateP256KeyPair();
const loggedIn = (exp = nowS() + 30 * 60, did: string | null = null) =>
  login.mockResolvedValueOnce({
    subOrganizationId: 'sub-1',
    walletAddress: '0x00000000000000000000000000000000000000aa',
    did,
    session: sessionToken(exp),
    sessionKey: { privateKey: session.privateKey, publicKey: session.publicKey },
    emailVerified: true,
    otherCredentials: false,
  });
const wrongCode = () =>
  login.mockRejectedValueOnce(new AccountsError('unauthenticated', 401, 'no'));

describe('credentialForCode', () => {
  it('signs in with the code sealed on the device, for the code that was sent', async () => {
    const codeHandle = await requestedHandle();
    loggedIn();

    await credentialForCode({ email: EMAIL, codeHandle, code: '123456' });

    expect(login).toHaveBeenCalledWith(
      expect.objectContaining({ accountsUrl: ACCOUNTS }),
      {
        email: EMAIL,
        codeId: 'code-1',
        code: '123456',
        encryptionTarget: TARGET,
      },
    );
    // The SDK makes every request; the code goes nowhere as it is.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps the session key as the console keeps a session: a bundle and the key it opens with', async () => {
    const codeHandle = await requestedHandle();
    loggedIn();

    const credential = await credentialForCode({ email: EMAIL, codeHandle, code: '1' });

    expect(credential).not.toBeNull();
    expect(
      decryptCredentialBundle(credential!.credentialBundle, credential!.privateKey),
    ).toBe(session.privateKey);
  });

  it('lasts the 15 minutes a code session lasts in the console', async () => {
    const codeHandle = await requestedHandle();
    loggedIn();

    const credential = await credentialForCode({ email: EMAIL, codeHandle, code: '1' });

    expect(credential!.sessionSeconds).toBe(15 * 60);
    expect(Math.abs(credential!.expiry - (nowS() + 15 * 60))).toBeLessThanOrEqual(1);
  });

  it("ends when Turnkey's session token ends, if that is sooner", async () => {
    const codeHandle = await requestedHandle();
    const exp = nowS() + 300;
    loggedIn(exp);

    const credential = await credentialForCode({ email: EMAIL, codeHandle, code: '1' });

    expect(credential!.expiry).toBe(exp);
    expect(credential!.sessionSeconds).toBeLessThanOrEqual(300);
    expect(credential!.sessionSeconds).toBeGreaterThan(290);
  });

  it('answers null for a wrong, used or expired code (401)', async () => {
    const codeHandle = await requestedHandle();
    login.mockRejectedValueOnce(new AccountsError('unauthenticated', 401, 'no'));
    await expect(
      credentialForCode({ email: EMAIL, codeHandle, code: '000000' }),
    ).resolves.toBeNull();
  });

  it('says how long to wait after too many wrong codes (429, Retry-After)', async () => {
    const codeHandle = await requestedHandle();
    login.mockRejectedValueOnce(new AccountsError('rate_limited', 429, 'wait', 900));
    const refusal = credentialForCode({ email: EMAIL, codeHandle, code: '1' });
    await expect(refusal).rejects.toBeInstanceOf(TooManyCodeTriesError);
    await expect(refusal).rejects.toMatchObject({ retryAfterSeconds: 900 });
  });

  it.each([404, 502, 503])("says codes can't be checked now (%i)", async (status) => {
    const codeHandle = await requestedHandle();
    login.mockRejectedValueOnce(new AccountsError('unavailable', status, 'later'));
    await expect(
      credentialForCode({ email: EMAIL, codeHandle, code: '1' }),
    ).rejects.toBeInstanceOf(EmailCodeUnavailableError);
  });

  it.each([400, 403, 500])('throws any other answer as it came (%i)', async (status) => {
    const codeHandle = await requestedHandle();
    login.mockRejectedValueOnce(new AccountsError('other', status, 'no'));
    await expect(
      credentialForCode({ email: EMAIL, codeHandle, code: '1' }),
    ).rejects.toBeInstanceOf(AccountsError);
  });

  it('throws when accounts cannot be reached', async () => {
    const codeHandle = await requestedHandle();
    login.mockRejectedValueOnce(new NetworkError('accounts', new TypeError('offline')));
    await expect(
      credentialForCode({ email: EMAIL, codeHandle, code: '1' }),
    ).rejects.toBeInstanceOf(NetworkError);
  });

  it('refuses a handle requestCode did not give, before signing in', async () => {
    await expect(
      credentialForCode({ email: EMAIL, codeHandle: 'otp-1', code: '1' }),
    ).rejects.toThrow('Not an email code handle');
    expect(login).not.toHaveBeenCalled();
  });

  // Recovery needs to know before it asks for a passkey: accounts refuses the
  // v1 recovery of an account that has a DID.
  it('also says, for recovery, whether the account has a DID', async () => {
    const codeHandle = await requestedHandle();
    loggedIn(undefined, 'did:dimo:abc');

    const signedIn = await codeSignIn({ email: EMAIL, codeHandle, code: '1' });

    expect(signedIn?.did).toBe('did:dimo:abc');
    expect(
      decryptCredentialBundle(
        signedIn!.credential.credentialBundle,
        signedIn!.credential.privateKey,
      ),
    ).toBe(session.privateKey);
  });

  // The v1 lookup hides an account that moved (it has a DID): the sign-in's
  // own answer is the account the console keeps in its place.
  it("hands back the account accounts' login names, in place of the v1 lookup", async () => {
    const codeHandle = await requestedHandle();
    login.mockResolvedValueOnce({
      subOrganizationId: 'sub-moved',
      walletAddress: '0x00000000000000000000000000000000000000cc',
      did: 'did:dimo:moved',
      session: sessionToken(nowS() + 30 * 60),
      sessionKey: { privateKey: session.privateKey, publicKey: session.publicKey },
      emailVerified: true,
      otherCredentials: true,
      hasPasskey: true,
      credentialIds: ['cred-1', 'cred-2'],
    });

    const signedIn = await codeSignIn({ email: EMAIL, codeHandle, code: '1' });

    expect(signedIn?.account).toEqual({
      subOrganizationId: 'sub-moved',
      walletAddress: '0x00000000000000000000000000000000000000cc',
      did: 'did:dimo:moved',
      hasPasskey: true,
      credentialIds: ['cred-1', 'cred-2'],
    });
  });

  it('reads an answer without the passkey facts as an account with none', async () => {
    const codeHandle = await requestedHandle();
    loggedIn();

    const signedIn = await codeSignIn({ email: EMAIL, codeHandle, code: '1' });

    expect(signedIn?.account).toEqual({
      subOrganizationId: 'sub-1',
      walletAddress: '0x00000000000000000000000000000000000000aa',
      did: null,
      hasPasskey: false,
      credentialIds: [],
    });
  });
});

// A code a sign-in used up, or Turnkey locked, is never handed out again.
// accounts sends an email no new code within 30 s of its last one, used up or
// not (it answers a decoy): the new code is asked for once those 30 s pass.
describe('the code a sign-in used up', () => {
  // setTimeout only: Date.now is the test's clock, and promises run as usual.
  beforeEach(() =>
    jest.useFakeTimers({
      doNotFake: [
        'Date',
        'hrtime',
        'nextTick',
        'performance',
        'queueMicrotask',
        'setImmediate',
      ],
    }),
  );
  afterEach(() => jest.useRealTimers());

  const signIn = (codeHandle: string, email = EMAIL) =>
    codeSignIn({ email, codeHandle, code: '123456' });

  // A new code, once requestCode has waited out what it had to.
  const askedAgain = async (codeId: string) => {
    fetchMock.mockResolvedValueOnce(sent(codeId));
    const asked = requestCode(EMAIL);
    await jest.runAllTimersAsync();
    return asked;
  };

  it('asks accounts for a new code after the code signed in', async () => {
    const first = await requestedHandle('code-1');
    loggedIn();
    await expect(signIn(first)).resolves.not.toBeNull();
    clock += 5_000;

    const second = await askedAgain('code-2');

    expect(second).not.toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('asks accounts for a new code after too many wrong codes (429)', async () => {
    const first = await requestedHandle('code-1');
    login.mockRejectedValueOnce(new AccountsError('rate_limited', 429, 'wait', 900));
    await expect(signIn(first)).rejects.toBeInstanceOf(TooManyCodeTriesError);

    const second = await askedAgain('code-2');

    expect(second).not.toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps the code after a first and a second wrong try: the person types it again', async () => {
    const first = await requestedHandle('code-1');

    wrongCode();
    await expect(signIn(first)).resolves.toBeNull();
    expect(await requestCode(EMAIL)).toBe(first);

    wrongCode();
    await expect(signIn(first)).resolves.toBeNull();
    expect(await requestCode(EMAIL)).toBe(first);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('asks accounts for a new code after the third wrong try, when Turnkey locks the code', async () => {
    const first = await requestedHandle('code-1');
    for (let i = 0; i < 3; i++) {
      wrongCode();
      await expect(signIn(first)).resolves.toBeNull();
    }

    const second = await askedAgain('code-2');

    expect(second).not.toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('counts wrong tries per code, not per email', async () => {
    const first = await requestedHandle('code-1');
    wrongCode();
    await signIn(first);
    wrongCode();
    await signIn(first);
    clock += 30_000;
    const second = await requestedHandle('code-2');

    wrongCode();
    await expect(signIn(second)).resolves.toBeNull();

    expect(await requestCode(EMAIL)).toBe(second);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('forgets the code for the email however it was typed', async () => {
    const first = await requestedHandle('code-1');
    loggedIn();
    await signIn(first, ' Sam@Harness.dev ');

    await askedAgain('code-2');

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  // A screen left open on an older code: the newer code is still the one in
  // the inbox, and accounts would send no other within 30 s of it.
  it('keeps a newer code when an older one signs in', async () => {
    const older = await requestedHandle('code-1');
    clock += 30_000;
    const newer = await requestedHandle('code-2');
    loggedIn();
    await signIn(older);

    expect(await requestCode(EMAIL)).toBe(newer);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('waits until 30 s after the used-up code went out before asking accounts', async () => {
    const first = await requestedHandle('code-1');
    loggedIn();
    await signIn(first);
    clock += 10_000;
    fetchMock.mockResolvedValueOnce(sent('code-2'));

    const asked = requestCode(EMAIL);
    await jest.advanceTimersByTimeAsync(19_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);

    expect(await asked).not.toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('asks at once when the used-up code went out 30 s ago', async () => {
    const first = await requestedHandle('code-1');
    clock += 25_000;
    loggedIn();
    await signIn(first);
    clock += 5_000;

    await requestedHandle('code-2');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('screens that ask while it waits get the one new code', async () => {
    const first = await requestedHandle('code-1');
    loggedIn();
    await signIn(first);
    fetchMock.mockResolvedValueOnce(sent('code-2'));

    const asked = [requestCode(EMAIL), requestCode(EMAIL)];
    await jest.runAllTimersAsync();
    const [a, b] = await Promise.all(asked);

    expect(a).toBe(b);
    expect(a).not.toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
