const mockPut = jest.fn(async () => ({ data: {} }));
jest.mock('axios', () => {
  const actual = jest.requireActual('axios');
  const client = {
    put: (...args: unknown[]) => mockPut(...(args as [])),
    post: jest.fn(),
    get: jest.fn(),
  };
  return {
    __esModule: true,
    ...actual,
    default: { ...actual.default, create: () => client },
  };
});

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
