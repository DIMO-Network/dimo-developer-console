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
import {
  CODE_RESEND_SECONDS,
  EmailCodeUnavailableError,
  TooManyCodeTriesError,
} from '@/services/emailCodeErrors';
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

// accounts' answers that aren't about the code itself: a 429 (too many wrong
// codes for the email, or too many requests) and its Retry-After; and a code
// route that can't serve now (404 before it is deployed, 502, 503, 504).
const UNAVAILABLE = new Set([404, 502, 503, 504]);
const explained = (error: unknown): unknown => {
  if (!(error instanceof AccountsError)) return error;
  if (error.status === 429) return new TooManyCodeTriesError(error.retryAfterSeconds);
  if (UNAVAILABLE.has(error.status)) return new EmailCodeUnavailableError(error.status);
  return error;
};

// The last code asked for per email, in this page, and one on its way: a screen
// that mounts again within accounts' gap, or a second screen asking at the same
// time, gets that code's handle instead of a decoy for a code never sent. A code
// used up (see markUsedUp) is kept only for when it went out.
const lastSent = new Map<string, { codeHandle: string; sentAt: number; usedUp?: true }>();
const sending = new Map<string, Promise<string>>();
const keyFor = (email: string) => email.trim().toLowerCase();

// Wrong tries accounts allows one code (MAX_CODE_ATTEMPTS): Turnkey locks it
// after the third.
const MAX_CODE_TRIES = 3;
const wrongTries = new Map<string, number>();

// A code a sign-in used up, or Turnkey locked, is not handed out again. Only
// the email's entry for this code changes: a newer code is still the one in the
// inbox.
const markUsedUp = (email: string, codeHandle: string) => {
  wrongTries.delete(codeHandle);
  const key = keyFor(email);
  const last = lastSent.get(key);
  if (last?.codeHandle === codeHandle) lastSent.set(key, { ...last, usedUp: true });
};

// A wrong code: the person types it again, until the third locks it.
const countWrongTry = (email: string, codeHandle: string) => {
  const tries = (wrongTries.get(codeHandle) ?? 0) + 1;
  if (tries >= MAX_CODE_TRIES) markUsedUp(email, codeHandle);
  else wrongTries.set(codeHandle, tries);
};

const send = async (email: string): Promise<string> => {
  try {
    const { codeId, encryptionTarget } = await requestEmailCode(sdkConfig(), { email });
    return JSON.stringify({ codeId, encryptionTarget } satisfies CodeHandle);
  } catch (error) {
    throw explained(error);
  }
};

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Emails a 6-digit code to the account. accounts answers the same whether or
// not the email has an account. Within CODE_RESEND_SECONDS of the last code
// sent to the email, that code's handle comes back and nothing is asked. When
// that code is used up, the new one is asked for once CODE_RESEND_SECONDS from
// it have passed: accounts sends none sooner, used up or not (it answers a
// decoy), so the answer waits for a code that really goes out.
export const requestCode = async (email: string): Promise<string> => {
  const key = keyFor(email);
  const recent = lastSent.get(key);
  const gapLeft = recent ? recent.sentAt + CODE_RESEND_SECONDS * 1000 - Date.now() : 0;
  if (recent && !recent.usedUp && gapLeft > 0) return recent.codeHandle;
  const pending = sending.get(key);
  if (pending) return pending;
  const request = (gapLeft > 0 ? pause(gapLeft).then(() => send(email)) : send(email))
    .then((codeHandle) => {
      lastSent.set(key, { codeHandle, sentAt: Date.now() });
      return codeHandle;
    })
    .finally(() => sending.delete(key));
  sending.set(key, request);
  return request;
};

// The account a code signed in to, as accounts' /v2/login/email names it. The
// v1 lookup (GET /api/account/<email>) answers "no account" for one that moved
// to accounts v2 (it has a DID), so for that account this is what the console
// keeps in the lookup's place. did is null for an account that hasn't moved.
export interface CodeAccount {
  subOrganizationId: string;
  walletAddress: `0x${string}`;
  did: string | null;
  hasPasskey: boolean;
  credentialIds: string[];
}

type EmailLogin = Awaited<ReturnType<typeof loginWithEmail>>;

// The SDK's answer is accounts' body as it came: hasPasskey and credentialIds
// are on it, though its type doesn't name them. Read as "none" when missing.
const accountOf = (login: EmailLogin): CodeAccount => {
  const { hasPasskey, credentialIds } = login as EmailLogin & {
    hasPasskey?: unknown;
    credentialIds?: unknown;
  };
  return {
    subOrganizationId: login.subOrganizationId,
    walletAddress: login.walletAddress,
    did: login.did ?? null,
    hasPasskey: hasPasskey === true,
    credentialIds: Array.isArray(credentialIds)
      ? credentialIds.filter((id): id is string => typeof id === 'string')
      : [],
  };
};

// A code's sign-in: the session (see credentialForCode), the account's DID,
// null for an account that hasn't moved to accounts v2, and the account (see
// CodeAccount). null when accounts refuses the code (401: wrong, used or
// expired). Throws TooManyCodeTriesError and EmailCodeUnavailableError (see
// explained), and anything else as it came. requestCode hands the code out
// again only while it can still sign in: not after it signed in, after the
// third wrong try, or after TooManyCodeTriesError.
export const codeSignIn = async ({
  email,
  codeHandle,
  code,
}: {
  email: string;
  codeHandle: string;
  code: string;
}): Promise<{
  credential: TurnkeyCredential;
  did: string | null;
  account: CodeAccount;
} | null> => {
  const { codeId, encryptionTarget } = readHandle(codeHandle);
  let login: EmailLogin;
  try {
    login = await loginWithEmail(sdkConfig(), { email, codeId, code, encryptionTarget });
  } catch (error) {
    if (error instanceof AccountsError && error.status === 401) {
      countWrongTry(email, codeHandle);
      return null;
    }
    const why = explained(error);
    if (why instanceof TooManyCodeTriesError) markUsedUp(email, codeHandle);
    throw why;
  }
  markUsedUp(email, codeHandle);
  const now = nowInSeconds();
  const expiry = Math.min(
    now + EMAIL_CODE_SESSION_SECONDS,
    tokenEnd(login.session) ?? Infinity,
  );
  return {
    credential: {
      ...sessionKeyBundle(login.sessionKey.privateKey),
      sessionSeconds: expiry - now,
      expiry,
      session: login.session,
    },
    did: login.did,
    account: accountOf(login),
  };
};

// The session the code opens, kept as the console keeps every session (see
// sessionKeyBundle). null when accounts refuses the code; see codeSignIn.
export const credentialForCode = async (args: {
  email: string;
  codeHandle: string;
  code: string;
}): Promise<TurnkeyCredential | null> => (await codeSignIn(args))?.credential ?? null;
