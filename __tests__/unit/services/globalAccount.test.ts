const mockPut = jest.fn(async () => ({ data: {} }));
const mockGet = jest.fn();
jest.mock('axios', () => {
  const actual = jest.requireActual('axios');
  const client = {
    put: (...args: unknown[]) => mockPut(...(args as [])),
    post: jest.fn(),
    get: (...args: unknown[]) => mockGet(...(args as [])),
  };
  return {
    __esModule: true,
    ...actual,
    default: { ...actual.default, create: () => client },
  };
});

import { AxiosError, AxiosHeaders } from 'axios';
import * as globalAccount from '@/services/globalAccount';
import type { TSignedRequest } from '@turnkey/http';

const signed = (type: string): TSignedRequest => ({
  body: JSON.stringify({ type }),
  stamp: { stampHeaderName: 'X-Stamp', stampHeaderValue: 'stamp' },
  url: 'https://api.turnkey.com/public/v1/submit/x',
});

describe('recoverPasskey', () => {
  it("sends the new passkey and the old passkeys' removal, both stamped by the code session", async () => {
    const signedCreateAuthenticatorsRequest = signed(
      'ACTIVITY_TYPE_CREATE_AUTHENTICATORS_V2',
    );
    const signedAuthenticatorRemoval = signed('ACTIVITY_TYPE_DELETE_AUTHENTICATORS');

    await globalAccount.recoverPasskey({
      email: 'dev+fleet@x.test',
      signedCreateAuthenticatorsRequest,
      signedAuthenticatorRemoval,
    });

    expect(mockPut).toHaveBeenCalledWith(
      '/api/account/recovery',
      {
        email: 'dev+fleet@x.test',
        signedCreateAuthenticatorsRequest,
        signedAuthenticatorRemoval,
      },
      { headers: { 'Content-Type': 'application/json' } },
    );
  });
});

// An account with no passkeys has nothing to remove: accounts refuses an empty
// DELETE_AUTHENTICATORS, and takes the removal as optional.
it('sends no removal for an account that had no passkeys', async () => {
  const signedCreateAuthenticatorsRequest = signed(
    'ACTIVITY_TYPE_CREATE_AUTHENTICATORS_V2',
  );

  await globalAccount.recoverPasskey({
    email: 'dev@x.test',
    signedCreateAuthenticatorsRequest,
    signedAuthenticatorRemoval: null,
  });

  expect(mockPut).toHaveBeenCalledWith(
    '/api/account/recovery',
    {
      email: 'dev@x.test',
      signedCreateAuthenticatorsRequest,
      signedAuthenticatorRemoval: null,
    },
    { headers: { 'Content-Type': 'application/json' } },
  );
});

// Turnkey retires its legacy OTP (INIT_OTP_AUTH, OTP_AUTH) and email recovery
// (INIT_USER_EMAIL_RECOVERY, RECOVER_USER) on 2027-01-16.
it("no longer offers accounts' routes on Turnkey's retired flows", () => {
  for (const retired of [
    'initOtpLogin',
    'otpLogin',
    'startEmailRecovery',
    'rewirePasskey',
  ]) {
    expect(globalAccount).not.toHaveProperty(retired);
  }
});

describe('getUserSubOrganization', () => {
  // Recovery and the session dialog look accounts up by email; an unknown one
  // is a 404 whose request URL holds the address.
  it('answers null for an unknown email, and logs nothing that carries it', async () => {
    const email = 'dev+fleet@x.test';
    const url = `/api/account/${encodeURIComponent(email)}`;
    mockGet.mockRejectedValueOnce(
      new AxiosError(
        'Request failed with status code 404',
        'ERR_BAD_REQUEST',
        {
          url,
          headers: new AxiosHeaders(),
        },
        undefined,
        {
          status: 404,
          statusText: 'Not Found',
          headers: {},
          config: { url, headers: new AxiosHeaders() },
          data: {},
        },
      ),
    );
    const logged = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(globalAccount.getUserSubOrganization(email)).resolves.toBeNull();

    const text = JSON.stringify(logged.mock.calls, (_key, value) =>
      value instanceof Error ? { ...value, message: value.message } : value,
    );
    expect(text).not.toContain('dev+fleet');
    expect(text).not.toContain('dev%2Bfleet');
    logged.mockRestore();
  });
});
