/**
 * @jest-environment node
 */
// The browser's passkey prompt, as the stamper makes it. Turnkey checks the
// stamp; here it is a fixed header.
const mockStamp = jest.fn(async () => ({
  stampHeaderName: 'X-Stamp-Webauthn',
  stampHeaderValue: 'passkey-stamp',
}));
jest.mock('@turnkey/sdk-browser', () => ({
  WebauthnStamper: jest.fn().mockImplementation(() => ({ stamp: mockStamp })),
}));
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }));
jest.mock('@/config/turnkey', () => ({ turnkeyConfig: { rpId: 'console.test' } }));

import { captureException } from '@sentry/nextjs';
import { TurnkeyError } from '@dimo-network/transactions/accounts';
import { decryptCredentialBundle, getPublicKey } from '@turnkey/crypto';
import { uint8ArrayFromHexString, uint8ArrayToHexString } from '@turnkey/encoding';
import { WebauthnStamper } from '@turnkey/sdk-browser';
import {
  accountForPasskeySession,
  accountForSession,
  passkeySession,
} from '@/services/accountSession';
import {
  AccountNeedsSupportError,
  EmailCodeUnavailableError,
  NoAccountForPasskeyError,
  PasskeyNotConfiguredError,
  PasskeySignInRefusedError,
  TooManyCodeTriesError,
  UnknownPasskeyError,
} from '@/services/emailCodeErrors';
import { AccountsError } from '@dimo-network/transactions/accounts';

const ACCOUNTS = 'https://accounts.test';
const TURNKEY = 'https://api.turnkey.test';
const PARENT_ORG = 'parent-org-1';

const nowS = () => Math.floor(Date.now() / 1000);
const b64url = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');
const sessionJwt = (exp: number) =>
  `${b64url({ alg: 'ES256' })}.${b64url({ exp, organization_id: 'sub-1' })}.sig`;
const answer = (status: number, body: unknown, retryAfter?: string) => ({
  ok: status < 400,
  status,
  text: async () => JSON.stringify(body),
  headers: {
    get: (name: string) =>
      name.toLowerCase() === 'retry-after' ? (retryAfter ?? null) : null,
  },
});
const stampLoginAnswer = (session: string) =>
  answer(200, { activity: { result: { stampLoginResult: { session } } } });

const fetchMock = jest.fn();
const realFetch = global.fetch;
const env = { ...process.env };
beforeAll(() => {
  process.env.NEXT_PUBLIC_GA_API = ACCOUNTS;
  process.env.NEXT_PUBLIC_TURNKEY_API_BASE_URL = TURNKEY;
  process.env.NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID = PARENT_ORG;
  global.fetch = fetchMock as unknown as typeof fetch;
});
afterAll(() => {
  process.env = env;
  global.fetch = realFetch;
});
beforeEach(() => fetchMock.mockReset());

const compressed = (privateKey: string) =>
  uint8ArrayToHexString(getPublicKey(uint8ArrayFromHexString(privateKey), true));

describe('passkeySession', () => {
  it("passkey sign-in on a fresh device: one STAMP_LOGIN against the parent org, for a key of the console's own", async () => {
    const jwt = sessionJwt(nowS() + 1800);
    fetchMock.mockResolvedValueOnce(stampLoginAnswer(jwt));

    const credential = await passkeySession();

    // No email and no lookup first: the parent org finds the passkey's account.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${TURNKEY}/public/v1/submit/stamp_login`);
    expect(new Headers(init.headers).get('X-Stamp-Webauthn')).toBe('passkey-stamp');
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({
      type: 'ACTIVITY_TYPE_STAMP_LOGIN',
      organizationId: PARENT_ORG,
      parameters: { invalidateExisting: false },
    });
    expect(WebauthnStamper).toHaveBeenCalledWith({ rpId: 'console.test' });
    // The stored credential opens to the key Turnkey made the session's API key.
    const sessionKey = decryptCredentialBundle(
      credential.credentialBundle,
      credential.privateKey,
    );
    expect(compressed(sessionKey)).toBe(body.parameters.publicKey);
    expect(credential.session).toBe(jwt);
  });

  it("lasts 30 minutes from before the prompt, or less when Turnkey's JWT ends sooner", async () => {
    const before = nowS();
    fetchMock.mockResolvedValueOnce(stampLoginAnswer(sessionJwt(before + 3600)));
    const full = await passkeySession();
    expect(full.sessionSeconds).toBeLessThanOrEqual(1800);
    expect(full.sessionSeconds).toBeGreaterThanOrEqual(1799);
    expect(full.expiry).toBeLessThanOrEqual(nowS() + 1801);

    fetchMock.mockResolvedValueOnce(stampLoginAnswer(sessionJwt(before + 600)));
    const short = await passkeySession();
    expect(short.expiry).toBe(before + 600);
    expect(short.sessionSeconds).toBeLessThanOrEqual(600);
  });

  it.each([401, 404])(
    "says a passkey Turnkey doesn't know is not a DIMO account's (%i)",
    async (status) => {
      fetchMock.mockResolvedValueOnce(
        answer(status, { message: 'no such authenticator' }),
      );
      await expect(passkeySession()).rejects.toBeInstanceOf(UnknownPasskeyError);
    },
  );

  it('says too many requests when Turnkey rate limits the sign-in (429)', async () => {
    fetchMock.mockResolvedValueOnce(answer(429, { message: 'rate limited' }));

    const failure = await passkeySession().catch((e) => e);

    expect(failure).toBeInstanceOf(TooManyCodeTriesError);
    expect(failure).not.toBeInstanceOf(UnknownPasskeyError);
  });

  // A clock-skewed stamp, or a parent org setting that is wrong: not the
  // passkey's fault. Reported with a fixed message and the status only, never
  // Turnkey's message, which can echo the request.
  it.each([400, 403])(
    'throws any other refusal (%i) as a passkey sign-in Turnkey refused, with its status only',
    async (status) => {
      fetchMock.mockResolvedValueOnce(
        answer(status, { message: 'timestamp outside window for sam@harness.dev' }),
      );

      const failure = await passkeySession().catch((e) => e);

      expect(failure).toBeInstanceOf(PasskeySignInRefusedError);
      expect(failure).not.toBeInstanceOf(UnknownPasskeyError);
      expect(failure.status).toBe(status);
      expect(failure.message).toBe(
        `Turnkey refused the passkey sign-in (HTTP ${status})`,
      );
      expect(failure.cause).toBeUndefined();
    },
  );

  it('throws an outage as it came (5xx)', async () => {
    fetchMock.mockResolvedValueOnce(answer(503, { message: 'unavailable' }));
    const failure = passkeySession();
    await expect(failure).rejects.toBeInstanceOf(TurnkeyError);
    await expect(failure).rejects.not.toBeInstanceOf(UnknownPasskeyError);
  });

  it('throws a closed prompt as it came, sending nothing', async () => {
    mockStamp.mockRejectedValueOnce(
      Object.assign(new Error('closed'), { name: 'NotAllowedError' }),
    );
    await expect(passkeySession()).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('passkeySession without the parent org setting', () => {
  const configured = process.env.NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID;
  beforeEach(() => {
    process.env.NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID = '';
    jest.clearAllMocks();
  });
  afterEach(() => {
    process.env.NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID = configured;
  });

  it('fails before any prompt or request, never as an unknown passkey, and reports once', async () => {
    const first = await passkeySession().catch((e) => e);
    const second = await passkeySession().catch((e) => e);

    expect(first).toBeInstanceOf(PasskeyNotConfiguredError);
    expect(first).not.toBeInstanceOf(UnknownPasskeyError);
    expect(second).toBeInstanceOf(PasskeyNotConfiguredError);
    expect(mockStamp).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(captureException).toHaveBeenCalledTimes(1);
    expect(String((captureException as jest.Mock).mock.calls[0][0].message)).toContain(
      'NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID',
    );
  });
});

describe('accountForSession', () => {
  it('reads the account with GET /api/v2/me and the session as Bearer', async () => {
    fetchMock.mockResolvedValueOnce(
      answer(200, {
        did: null,
        email: 'sam@harness.dev',
        emailVerified: true,
        subOrganizationId: 'sub-1',
        walletAddress: '0x00000000000000000000000000000000000000aa',
        smartAccount: null,
        hasPasskey: true,
        credentialIds: ['cred-1'],
        hasPhone: false,
      }),
    );

    // smartAccount null: not deployed (the sign-in deploys it first).
    await expect(accountForSession('tk.session.jwt')).resolves.toEqual({
      email: 'sam@harness.dev',
      subOrganizationId: 'sub-1',
      hasPasskey: true,
      deployed: false,
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${ACCOUNTS}/api/v2/me`);
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer tk.session.jwt');
  });

  // A live session was just opened (a code used up, a passkey stamped): a
  // hiccup of /v2/me must not throw it away.
  describe('when GET /v2/me fails right after the session opened', () => {
    const meBody = {
      did: null,
      email: 'sam@harness.dev',
      emailVerified: true,
      subOrganizationId: 'sub-1',
      walletAddress: '0x00000000000000000000000000000000000000aa',
      smartAccount: null,
      hasPasskey: true,
      credentialIds: ['cred-1'],
      hasPhone: false,
    };
    const meCalls = () =>
      fetchMock.mock.calls.filter(([url]) => String(url) === `${ACCOUNTS}/api/v2/me`);

    it.each([429, 503])(
      'asks once more after a %i, and goes on when that works',
      async (status) => {
        fetchMock
          .mockResolvedValueOnce(answer(status, { error: { code: 'unavailable' } }))
          .mockResolvedValueOnce(answer(200, meBody));

        await expect(accountForSession('tk.session.jwt')).resolves.toMatchObject({
          email: 'sam@harness.dev',
        });
        expect(meCalls()).toHaveLength(2);
      },
    );

    it('says too many requests when the second try is a 429 too', async () => {
      fetchMock.mockResolvedValue(answer(429, { error: { code: 'rate_limited' } }));
      await expect(accountForSession('tk.session.jwt')).rejects.toBeInstanceOf(
        TooManyCodeTriesError,
      );
      expect(meCalls()).toHaveLength(2);
    });

    it('says unavailable when the second try is a 503 too', async () => {
      fetchMock.mockResolvedValue(answer(503, { error: { code: 'unavailable' } }));
      await expect(accountForSession('tk.session.jwt')).rejects.toBeInstanceOf(
        EmailCodeUnavailableError,
      );
      expect(meCalls()).toHaveLength(2);
    });

    it('asks only once for an answer that is final (401)', async () => {
      fetchMock.mockResolvedValue(answer(401, { error: { code: 'unauthenticated' } }));
      await expect(accountForSession('tk.session.jwt')).rejects.toBeInstanceOf(
        AccountsError,
      );
      expect(meCalls()).toHaveLength(1);
    });

    // accounts' final 409: two accounts record the session's sub-organization.
    it('says the account needs developer support for a 409 without Retry-After, asking once', async () => {
      fetchMock.mockResolvedValue(
        answer(409, {
          error: { code: 'conflict', message: 'ambiguous account; contact support' },
        }),
      );
      await expect(accountForSession('tk.session.jwt')).rejects.toBeInstanceOf(
        AccountNeedsSupportError,
      );
      expect(meCalls()).toHaveLength(1);
    });

    it('throws a 409 with Retry-After as it came, asking once', async () => {
      fetchMock.mockResolvedValue(
        answer(409, { error: { code: 'conflict', message: 'busy' } }, '5'),
      );
      const failure = await accountForSession('tk.session.jwt').catch((e) => e);
      expect(failure).toBeInstanceOf(AccountsError);
      expect(failure).not.toBeInstanceOf(AccountNeedsSupportError);
      expect(meCalls()).toHaveLength(1);
    });
  });
});

// The account a passkey session Turnkey minted seconds ago belongs to.
describe('accountForPasskeySession', () => {
  const meCalls = () =>
    fetchMock.mock.calls.filter(([url]) => String(url) === `${ACCOUNTS}/api/v2/me`);

  it('reads the account as accountForSession does', async () => {
    fetchMock.mockResolvedValueOnce(
      answer(200, {
        did: null,
        email: 'sam@harness.dev',
        emailVerified: true,
        subOrganizationId: 'sub-1',
        walletAddress: '0x00000000000000000000000000000000000000aa',
        smartAccount: null,
        hasPasskey: true,
        credentialIds: ['cred-1'],
        hasPhone: false,
      }),
    );

    await expect(accountForPasskeySession('tk.passkey.jwt')).resolves.toEqual({
      email: 'sam@harness.dev',
      subOrganizationId: 'sub-1',
      hasPasskey: true,
      deployed: false,
    });
  });

  // A session seconds old hasn't ended: the passkey's sub-organization has no
  // account row. Developer support, with a name of its own for the report, so
  // a misconfiguration (accounts on another Turnkey org) still shows.
  it('says a 401 needs developer support: no account for the passkey', async () => {
    fetchMock.mockResolvedValue(answer(401, { error: { code: 'unauthenticated' } }));

    const failure = await accountForPasskeySession('tk.passkey.jwt').catch((e) => e);

    expect(failure).toBeInstanceOf(NoAccountForPasskeyError);
    expect(failure).toBeInstanceOf(AccountNeedsSupportError);
    expect(failure.name).toBe('NoAccountForPasskeyError');
    expect(failure.cause).toBeUndefined();
    expect(meCalls()).toHaveLength(1);
  });

  it('passes on anything else as accountForSession throws it', async () => {
    fetchMock.mockResolvedValue(answer(403, { error: { code: 'forbidden' } }));

    const failure = await accountForPasskeySession('tk.passkey.jwt').catch((e) => e);

    expect(failure).toBeInstanceOf(AccountsError);
    expect(failure).not.toBeInstanceOf(AccountNeedsSupportError);
  });
});
