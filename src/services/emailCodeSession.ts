'use client';
import {
  AccountsError,
  loginWithEmail,
  requestEmailCode,
  type SdkConfig,
} from '@dimo-network/transactions/accounts';
import { jwtDecode } from 'jwt-decode';
import { EMAIL_CODE_SESSION_SECONDS } from '@/config/sessionLengths';
import type { TurnkeyCredential } from '@/services/consoleSignIn';
import { sessionKeyBundle } from '@/services/sessionKeyBundle';

// A session from an emailed code, for sign-in and for passkey recovery, on
// Turnkey's current OTP flow (INIT_OTP_V3, VERIFY_OTP_V2, OTP_LOGIN_V2) through
// accounts' v2 routes. The SDK seals the code to Turnkey's enclave in the
// browser, so the code never leaves it as typed, and the session's API key is
// a key made here.

// requestEmailCode and loginWithEmail read accountsUrl alone. NEXT_PUBLIC_GA_API
// is accounts' origin, as for every other accounts call (`${GA_API}/api/...`);
// the SDK adds /api/v2. The console uses no dauth or directory.
const sdkConfig = (): SdkConfig => ({
  accountsUrl: process.env.NEXT_PUBLIC_GA_API!,
  dauthUrl: '',
  directoryUrl: '',
  turnkeyParentOrgId: process.env.NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID!,
  rpcUrls: {},
});

// What a typed code is checked against: its id, and the target Turnkey's
// enclave signed for sealing it. The pages hold it as they held an otpId and
// hand it back with the code.
interface CodeHandle {
  codeId: string;
  encryptionTarget: string;
}

const readHandle = (codeHandle: string): CodeHandle => {
  try {
    const { codeId, encryptionTarget } = JSON.parse(codeHandle) ?? {};
    if (typeof codeId === 'string' && typeof encryptionTarget === 'string') {
      return { codeId, encryptionTarget };
    }
  } catch {
    // falls through
  }
  throw new Error('Not an email code handle');
};

// Counted up, so the console never thinks the key lives longer than it does.
const nowInSeconds = () => Math.ceil(Date.now() / 1000);

// When Turnkey's session token says the session ends, in seconds.
const tokenEnd = (token: string): number | null => {
  try {
    const { exp } = jwtDecode(token);
    return typeof exp === 'number' ? exp : null;
  } catch {
    return null;
  }
};

// Emails a 6-digit code to the account. accounts answers the same whether or
// not the email has an account.
export const requestCode = async (email: string): Promise<string> => {
  const { codeId, encryptionTarget } = await requestEmailCode(sdkConfig(), { email });
  return JSON.stringify({ codeId, encryptionTarget } satisfies CodeHandle);
};

// The session the code opens, kept as the console keeps every session (see
// sessionKeyBundle). null when accounts refuses the code: wrong, used,
// expired, or too many tries.
export const credentialForCode = async ({
  email,
  codeHandle,
  code,
}: {
  email: string;
  codeHandle: string;
  code: string;
}): Promise<TurnkeyCredential | null> => {
  const { codeId, encryptionTarget } = readHandle(codeHandle);
  let login: Awaited<ReturnType<typeof loginWithEmail>>;
  try {
    login = await loginWithEmail(sdkConfig(), { email, codeId, code, encryptionTarget });
  } catch (error) {
    if (error instanceof AccountsError && error.status >= 400 && error.status < 500) {
      return null;
    }
    throw error;
  }
  const now = nowInSeconds();
  const expiry = Math.min(
    now + EMAIL_CODE_SESSION_SECONDS,
    tokenEnd(login.session) ?? Infinity,
  );
  return {
    ...sessionKeyBundle(login.sessionKey.privateKey),
    sessionSeconds: expiry - now,
    expiry,
  };
};
