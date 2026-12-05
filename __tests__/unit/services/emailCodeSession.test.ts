/**
 * @jest-environment node
 */
jest.mock('@dimo-network/transactions/accounts', () => ({
  ...jest.requireActual('@dimo-network/transactions/accounts'),
  loginWithEmail: jest.fn(),
}));

import { inspect } from 'node:util';
import {
  AccountsError,
  loginWithEmail,
  NetworkError,
} from '@dimo-network/transactions/accounts';
import { decryptCredentialBundle, generateP256KeyPair } from '@turnkey/crypto';
import {
  AccountNeedsSupportError,
  EmailCodeUnavailableError,
  NoAccountForEmailError,
  SignUpConflictError,
  TooManyCodeTriesError,
} from '@/services/emailCodeErrors';
import {
  codeSignIn,
  forgetProvenCode,
  hasProvenCode,
  requestCode,
  signUpWithProvenCode,
} from '@/services/emailCodeSession';
import {
  emailCodeProof,
  noAccountFor,
  secretsOf,
} from '@/utils/__fixtures__/emailCodeProof';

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

describe('codeSignIn', () => {
  it('signs in with the code sealed on the device, for the code that was sent', async () => {
    const codeHandle = await requestedHandle();
    loggedIn();

    await codeSignIn({ email: EMAIL, codeHandle, code: '123456' });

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

  it('lasts the 15 minutes a code session lasts in the console', async () => {
    const codeHandle = await requestedHandle();
    loggedIn();

    const { credential } = (await codeSignIn({ email: EMAIL, codeHandle, code: '1' }))!;

    expect(credential.sessionSeconds).toBe(15 * 60);
    expect(Math.abs(credential.expiry - (nowS() + 15 * 60))).toBeLessThanOrEqual(1);
  });

  it("ends when Turnkey's session token ends, if that is sooner", async () => {
    const codeHandle = await requestedHandle();
    const exp = nowS() + 300;
    loggedIn(exp);

    const { credential } = (await codeSignIn({ email: EMAIL, codeHandle, code: '1' }))!;

    expect(credential.expiry).toBe(exp);
    expect(credential.sessionSeconds).toBeLessThanOrEqual(300);
    expect(credential.sessionSeconds).toBeGreaterThan(290);
  });

  it('answers null for a wrong, used or expired code (401)', async () => {
    const codeHandle = await requestedHandle();
    login.mockRejectedValueOnce(new AccountsError('unauthenticated', 401, 'no'));
    await expect(
      codeSignIn({ email: EMAIL, codeHandle, code: '000000' }),
    ).resolves.toBeNull();
  });

  it('says how long to wait after too many wrong codes (429, Retry-After)', async () => {
    const codeHandle = await requestedHandle();
    login.mockRejectedValueOnce(new AccountsError('rate_limited', 429, 'wait', 900));
    const refusal = codeSignIn({ email: EMAIL, codeHandle, code: '1' });
    await expect(refusal).rejects.toBeInstanceOf(TooManyCodeTriesError);
    await expect(refusal).rejects.toMatchObject({ retryAfterSeconds: 900 });
  });

  it.each([404, 502, 503])("says codes can't be checked now (%i)", async (status) => {
    const codeHandle = await requestedHandle();
    login.mockRejectedValueOnce(new AccountsError('unavailable', status, 'later'));
    await expect(
      codeSignIn({ email: EMAIL, codeHandle, code: '1' }),
    ).rejects.toBeInstanceOf(EmailCodeUnavailableError);
  });

  it.each([400, 403, 500])('throws any other answer as it came (%i)', async (status) => {
    const codeHandle = await requestedHandle();
    login.mockRejectedValueOnce(new AccountsError('other', status, 'no'));
    await expect(
      codeSignIn({ email: EMAIL, codeHandle, code: '1' }),
    ).rejects.toBeInstanceOf(AccountsError);
  });

  // accounts' final 409 (no Retry-After): legacy accounts for the email, or a
  // Turnkey sub-org it won't take over. Developer support, not a wrong code.
  it('says an account accounts answers with a 409 without Retry-After needs developer support', async () => {
    const codeHandle = await requestedHandle();
    login.mockRejectedValueOnce(
      new AccountsError('conflict', 409, 'this account needs support to sign in'),
    );

    const failure = await codeSignIn({ email: EMAIL, codeHandle, code: '1' }).catch(
      (e) => e,
    );

    expect(failure).toBeInstanceOf(AccountNeedsSupportError);
    expect(failure.cause).toBeUndefined();
    expect(login).toHaveBeenCalledTimes(1);
  });

  it('throws a 409 with Retry-After as it came: accounts says that one is temporary', async () => {
    const codeHandle = await requestedHandle();
    login.mockRejectedValueOnce(new AccountsError('conflict', 409, 'busy', 5));

    const failure = await codeSignIn({ email: EMAIL, codeHandle, code: '1' }).catch(
      (e) => e,
    );

    expect(failure).toBeInstanceOf(AccountsError);
    expect(failure).not.toBeInstanceOf(AccountNeedsSupportError);
  });

  it('throws when accounts cannot be reached', async () => {
    const codeHandle = await requestedHandle();
    login.mockRejectedValueOnce(new NetworkError('accounts', new TypeError('offline')));
    await expect(
      codeSignIn({ email: EMAIL, codeHandle, code: '1' }),
    ).rejects.toBeInstanceOf(NetworkError);
  });

  it('refuses a handle requestCode did not give, before signing in', async () => {
    await expect(
      codeSignIn({ email: EMAIL, codeHandle: 'otp-1', code: '1' }),
    ).rejects.toThrow('Not an email code handle');
    expect(login).not.toHaveBeenCalled();
  });

  it('hands back the session and the sub-organization the code signed in to', async () => {
    const codeHandle = await requestedHandle();
    const exp = nowS() + 30 * 60;
    loggedIn(exp, null);

    const signedIn = await codeSignIn({ email: EMAIL, codeHandle, code: '1' });

    expect(Object.keys(signedIn!).sort()).toEqual(['credential', 'subOrganizationId']);
    expect(signedIn!.subOrganizationId).toBe('sub-1');
    // Turnkey's session JWT, for accounts' /v2/me routes and the server's check.
    expect(signedIn!.credential.session).toBe(sessionToken(exp));
    expect(
      decryptCredentialBundle(
        signedIn!.credential.credentialBundle,
        signedIn!.credential.privateKey,
      ),
    ).toBe(session.privateKey);
  });
});

// accounts answers a proven code for an email with no account with 404
// not_found (the SDK's NoAccountError, which carries the proof), and the code
// stays usable for sign-up. The proof holds the session's private key: it stays
// in this module, and what leaves it says only that there is no account.
describe('a code for an email with no account', () => {
  // The first session's JWT, for the clock of the test that asks.
  const accountJwt = () => sessionToken(nowS() + 30 * 60);
  const created = (session: string | null = accountJwt()) =>
    answer(201, {
      account: {
        did: null,
        email: EMAIL,
        emailVerified: true,
        subOrganizationId: 'sub-new',
        walletAddress: '0x00000000000000000000000000000000000000aa',
        smartAccount: {
          address: '0x00000000000000000000000000000000000000bb',
          chain: 'POLYGON',
        },
      },
      ...(session !== null && { session }),
    });
  const accountsCalls = () =>
    fetchMock.mock.calls.filter(([url]) => String(url) === `${ACCOUNTS}/api/v2/accounts`);

  const proven = async () => {
    const proof = emailCodeProof();
    const codeHandle = await requestedHandle('code-new');
    login.mockRejectedValueOnce(noAccountFor(proof));
    const refusal = await codeSignIn({ email: EMAIL, codeHandle, code: '123456' }).then(
      () => null,
      (error: unknown) => error,
    );
    return { proof, refusal };
  };

  afterEach(() => forgetProvenCode(EMAIL));

  it('says there is no account, and keeps the proof for sign-up', async () => {
    const { refusal } = await proven();

    expect(refusal).toBeInstanceOf(NoAccountForEmailError);
    // Not "codes are unavailable", though accounts answered 404.
    expect(refusal).not.toBeInstanceOf(EmailCodeUnavailableError);
    expect(hasProvenCode(EMAIL)).toBe(true);
    expect(hasProvenCode(' Sam@Harness.dev ')).toBe(true);
    expect(hasProvenCode('other@harness.dev')).toBe(false);
  });

  it('throws an error that carries no key, token or cause', async () => {
    const { proof, refusal } = await proven();
    const error = refusal as NoAccountForEmailError;

    const surfaces = [
      String(error),
      error.stack ?? '',
      JSON.stringify(error),
      JSON.stringify({ ...error }),
      inspect(error, { showHidden: true, depth: 5 }),
      JSON.stringify(
        Object.getOwnPropertyNames(error).map((name) => [
          name,
          String((error as unknown as Record<string, unknown>)[name]),
        ]),
      ),
    ];
    for (const secret of secretsOf(proof)) {
      for (const surface of surfaces) expect(surface).not.toContain(secret);
    }
    expect(error.cause).toBeUndefined();
    expect('proof' in error).toBe(false);
  });

  it('signs up with the kept proof: one POST /api/v2/accounts, with no second code check', async () => {
    const { proof } = await proven();
    fetchMock.mockResolvedValueOnce(created());

    const signedUp = await signUpWithProvenCode({ email: EMAIL });

    expect(accountsCalls()).toHaveLength(1);
    const body = JSON.parse(accountsCalls()[0][1].body);
    expect(body).toMatchObject({
      email: EMAIL,
      proof: { codeId: 'code-new', verificationToken: proof.verificationToken },
      sessionPublicKey: proof.sessionKey.publicKey,
      clientSignature: proof.clientSignature,
      signupSignature: { publicKey: proof.sessionKey.publicKey },
      smartAccount: { chain: 'POLYGON' },
    });
    expect(body).not.toHaveProperty('passkey');
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).endsWith('/email-codes/verify')),
    ).toBe(false);
    expect(signedUp.subOrganizationId).toBe('sub-new');
    expect(signedUp.email).toBe(EMAIL);
  });

  it("opens the account's first session: the proof's key and the JWT accounts answered", async () => {
    const { proof } = await proven();
    fetchMock.mockResolvedValueOnce(created());

    const { credential } = await signUpWithProvenCode({ email: EMAIL });

    expect(credential.session).toBe(accountJwt());
    expect(
      decryptCredentialBundle(credential.credentialBundle, credential.privateKey),
    ).toBe(proof.sessionKey.privateKey);
    expect(credential.sessionSeconds).toBe(15 * 60);
  });

  it('hands accounts the passkey made for the account', async () => {
    await proven();
    fetchMock.mockResolvedValueOnce(created());
    const passkey = {
      challenge: 'challenge-1',
      attestation: {
        credentialId: 'cred-1',
        clientDataJson: 'client-data',
        attestationObject: 'attestation',
        transports: ['AUTHENTICATOR_TRANSPORT_INTERNAL'],
      },
    };

    await signUpWithProvenCode({ email: EMAIL, passkey });

    expect(JSON.parse(accountsCalls()[0][1].body).passkey).toEqual(passkey);
  });

  it('forgets the proof once accounts took it', async () => {
    await proven();
    fetchMock.mockResolvedValueOnce(created());
    await signUpWithProvenCode({ email: EMAIL });

    expect(hasProvenCode(EMAIL)).toBe(false);
    await expect(signUpWithProvenCode({ email: EMAIL })).rejects.toThrow();
    expect(accountsCalls()).toHaveLength(1);
  });

  it('forgets the proof when accounts refuses the sign-up, and the error carries none of it', async () => {
    const { proof } = await proven();
    fetchMock.mockResolvedValueOnce(
      answer(401, { error: { code: 'unauthenticated', message: 'bad proof' } }),
    );

    const refusal = await signUpWithProvenCode({ email: EMAIL }).catch((e) => e);

    expect(refusal).toBeInstanceOf(AccountsError);
    expect(hasProvenCode(EMAIL)).toBe(false);
    for (const secret of secretsOf(proof)) {
      expect(inspect(refusal, { showHidden: true, depth: 5 })).not.toContain(secret);
    }
  });

  it.each([400, 401])(
    'forgets the proof when accounts refuses it (%i)',
    async (status) => {
      await proven();
      fetchMock.mockResolvedValueOnce(answer(status, { error: { code: 'refused' } }));
      await signUpWithProvenCode({ email: EMAIL }).catch(() => undefined);
      expect(hasProvenCode(EMAIL)).toBe(false);
    },
  );

  it('keeps the proof on a 429, and says how long to wait', async () => {
    await proven();
    fetchMock.mockResolvedValueOnce(
      answer(
        429,
        { error: { code: 'rate_limited', message: 'wait' } },
        { 'retry-after': '900' },
      ),
    );

    const refusal = await signUpWithProvenCode({ email: EMAIL }).catch((e) => e);

    expect(refusal).toBeInstanceOf(TooManyCodeTriesError);
    expect(refusal).toMatchObject({ retryAfterSeconds: 900 });
    expect(hasProvenCode(EMAIL)).toBe(true);
  });

  it.each([502, 503, 504])(
    'keeps the proof on a %i, which accounts never used, for another try',
    async (status) => {
      await proven();
      fetchMock.mockResolvedValueOnce(answer(status, { error: { code: 'unavailable' } }));
      await expect(signUpWithProvenCode({ email: EMAIL })).rejects.toBeInstanceOf(
        EmailCodeUnavailableError,
      );
      expect(hasProvenCode(EMAIL)).toBe(true);

      fetchMock.mockResolvedValueOnce(created());
      await expect(signUpWithProvenCode({ email: EMAIL })).resolves.toBeDefined();
    },
  );

  it('keeps the proof on a 500, throwing it as it came', async () => {
    await proven();
    fetchMock.mockResolvedValueOnce(answer(500, { error: { code: 'internal' } }));
    await expect(signUpWithProvenCode({ email: EMAIL })).rejects.toBeInstanceOf(
      AccountsError,
    );
    expect(hasProvenCode(EMAIL)).toBe(true);
  });

  it('keeps the proof when accounts could not be reached, for another try', async () => {
    await proven();
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));

    await expect(signUpWithProvenCode({ email: EMAIL })).rejects.toBeInstanceOf(
      NetworkError,
    );
    expect(hasProvenCode(EMAIL)).toBe(true);
  });

  it('refuses a sign-up answer that opened no session', async () => {
    await proven();
    fetchMock.mockResolvedValueOnce(created(null));

    await expect(signUpWithProvenCode({ email: EMAIL })).rejects.toThrow(
      'opened no session',
    );
  });

  it('sends nothing without a proven code', async () => {
    await expect(signUpWithProvenCode({ email: 'nobody@harness.dev' })).rejects.toThrow();
    expect(accountsCalls()).toHaveLength(0);
  });

  // A console account older than global accounts gets no sign-up.
  it('can forget the proof unused', async () => {
    await proven();
    forgetProvenCode(' SAM@harness.dev');
    expect(hasProvenCode(EMAIL)).toBe(false);
  });

  // The code itself is spent for sign-in: a new request waits out accounts' gap.
  it('does not hand the code out again', async () => {
    const codeHandle = JSON.stringify({ codeId: 'code-new', encryptionTarget: TARGET });
    await proven();
    clock += 5_000;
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
    try {
      fetchMock.mockResolvedValueOnce(sent('code-2'));
      const asked = requestCode(EMAIL);
      await jest.runAllTimersAsync();
      const again = await asked;
      expect(again).not.toBe(codeHandle);
      expect(JSON.parse(again).codeId).toBe('code-2');
    } finally {
      jest.useRealTimers();
    }
  });

  // The deploy is the sign-in's (AuthProvider, ensureDeployed): sign-up only
  // says whether accounts deployed it.
  it('says whether accounts deployed the smart account, deploying nothing itself', async () => {
    await proven();
    fetchMock.mockResolvedValueOnce(created());
    await expect(signUpWithProvenCode({ email: EMAIL })).resolves.toMatchObject({
      deployed: true,
    });

    clock += 30_000;
    await proven();
    fetchMock.mockResolvedValueOnce(
      answer(201, {
        account: {
          did: null,
          email: EMAIL,
          emailVerified: true,
          subOrganizationId: 'sub-new',
          walletAddress: '0x00000000000000000000000000000000000000aa',
          smartAccount: null,
        },
        session: accountJwt(),
      }),
    );
    await expect(signUpWithProvenCode({ email: EMAIL })).resolves.toMatchObject({
      deployed: false,
    });
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).endsWith('/api/v2/me/deploy')),
    ).toBe(false);
  });
});

// A code a sign-in used up, or Turnkey locked, is never handed out again.
// accounts sends an email no new code within 30 s of its last one, used up or
// not (it answers a decoy): the new code is asked for once those 30 s pass.
// POST /v2/accounts answering 409: accounts has an account for the email,
// though its code had just proved there was none (an earlier try whose answer
// was lost, or another tab). As the other apps: forget the proof, and a fresh
// code signs in; the same email proven and refused again is for support.
describe('a sign-up accounts answers 409: the account exists', () => {
  const proveNoAccount = async (email: string) => {
    const proof = emailCodeProof();
    fetchMock.mockResolvedValueOnce(sent(`code-${clock}`));
    const codeHandle = await requestCode(email);
    login.mockRejectedValueOnce(noAccountFor(proof));
    await expect(
      codeSignIn({ email, codeHandle, code: '123456' }),
    ).rejects.toBeInstanceOf(NoAccountForEmailError);
    return proof;
  };
  const signUpRefused = async (email: string) => {
    fetchMock.mockResolvedValueOnce(
      answer(409, { error: { code: 'conflict', message: 'account exists: sign in' } }),
    );
    return signUpWithProvenCode({ email }).catch((e) => e);
  };

  it('forgets the proof and says the account exists, for a fresh code', async () => {
    const proof = await proveNoAccount('race1@harness.dev');

    const refusal = await signUpRefused('race1@harness.dev');

    expect(refusal).toBeInstanceOf(SignUpConflictError);
    expect(refusal.again).toBe(false);
    expect(hasProvenCode('race1@harness.dev')).toBe(false);
    // Nothing of the proof, and no cause that could hold it.
    expect(refusal.cause).toBeUndefined();
    for (const secret of secretsOf(proof)) {
      expect(inspect(refusal, { showHidden: true, depth: 5 })).not.toContain(secret);
    }
  });

  it('says it happened again when the same email, proven again with no account, is refused again', async () => {
    await proveNoAccount('race2@harness.dev');
    await signUpRefused('race2@harness.dev');
    // The fresh code, once accounts sends one (30 s after the used one).
    clock += 31_000;
    await proveNoAccount('Race2@harness.dev ');

    const again = await signUpRefused('Race2@harness.dev ');

    expect(again).toBeInstanceOf(SignUpConflictError);
    expect(again.again).toBe(true);
    expect(hasProvenCode('race2@harness.dev')).toBe(false);
  });

  it("doesn't count another email's refusal", async () => {
    await proveNoAccount('race3@harness.dev');
    await signUpRefused('race3@harness.dev');
    await proveNoAccount('race4@harness.dev');

    expect((await signUpRefused('race4@harness.dev')).again).toBe(false);
  });
});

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

  // A support 409 sends the person back to the start. The same email again must
  // get a new code, not this one's handle, which would answer "That code didn't
  // work" instead of the support message.
  it('asks accounts for a new code after a 409 that needs developer support', async () => {
    const first = await requestedHandle('code-1');
    login.mockRejectedValueOnce(
      new AccountsError('conflict', 409, 'this account needs support to sign in'),
    );
    await expect(signIn(first)).rejects.toBeInstanceOf(AccountNeedsSupportError);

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
