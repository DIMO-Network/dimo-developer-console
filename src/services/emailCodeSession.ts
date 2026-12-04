'use client';
import {
  AccountsError,
  deployWallet,
  getMeWithSession,
  loginWithEmail,
  NoAccountError,
  requestEmailCode,
  signUpWithEmail,
  type EmailCodeProof,
  type SignupPasskey,
  type SupportedChain,
} from '@dimo-network/transactions/accounts';
import { EMAIL_CODE_SESSION_SECONDS } from '@/config/sessionLengths';
import { accountsSdkConfig, sessionTokenEnd } from '@/services/accountsSdk';
import type { TurnkeyCredential } from '@/services/consoleSignIn';
import {
  AccountNotDeployedError,
  CODE_RESEND_SECONDS,
  EmailCodeUnavailableError,
  errorName,
  NoAccountForEmailError,
  TooManyCodeTriesError,
} from '@/services/emailCodeErrors';
import { sessionKeyBundle } from '@/services/sessionKeyBundle';

// A session from an emailed code, for sign-in, sign-up and passkey recovery, on
// Turnkey's current OTP flow (INIT_OTP_V3, VERIFY_OTP_V2, OTP_LOGIN_V2) through
// accounts' v2 routes. The SDK seals the code to Turnkey's enclave in the
// browser, so the code never leaves it as typed, and the session's API key is
// a key made here.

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

// A code session as the console keeps every session (sessionKeyBundle): it
// lasts EMAIL_CODE_SESSION_SECONDS, or less when Turnkey's JWT ends sooner.
const codeCredential = (
  sessionPrivateKey: string,
  session: string,
): TurnkeyCredential => {
  const now = nowInSeconds();
  const expiry = Math.min(
    now + EMAIL_CODE_SESSION_SECONDS,
    sessionTokenEnd(session) ?? Infinity,
  );
  return {
    ...sessionKeyBundle(sessionPrivateKey),
    sessionSeconds: expiry - now,
    expiry,
    session,
  };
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
    const { codeId, encryptionTarget } = await requestEmailCode(accountsSdkConfig(), {
      email,
    });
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

// A proven code for an email with no account, for its sign-up: the code's id
// and the SDK's proof (the session key, the verification token and the login
// signature). Only this module holds it, in memory, by email: it never goes in
// a URL, a cookie, storage, a Server Action, a log or a report.
const provenCodes = new Map<string, { codeId: string; proof: EmailCodeProof }>();

// A code's sign-in: the session (see codeCredential) and the sub-organization
// the code signed in to. null when accounts refuses the code (401: wrong, used
// or expired). Throws NoAccountForEmailError for a right code and an email with
// no account (its proof is kept for signUpWithProvenCode), TooManyCodeTriesError
// and EmailCodeUnavailableError (see explained), and anything else as it came.
// requestCode hands the code out again only while it can still sign in: not
// after it signed in or proved an email with no account, after the third wrong
// try, or after TooManyCodeTriesError.
export const codeSignIn = async ({
  email,
  codeHandle,
  code,
}: {
  email: string;
  codeHandle: string;
  code: string;
}): Promise<{ credential: TurnkeyCredential; subOrganizationId: string } | null> => {
  const { codeId, encryptionTarget } = readHandle(codeHandle);
  let login: Awaited<ReturnType<typeof loginWithEmail>>;
  try {
    login = await loginWithEmail(accountsSdkConfig(), {
      email,
      codeId,
      code,
      encryptionTarget,
    });
  } catch (error) {
    // Before explained: this 404 is no outage. Only the proof is taken from
    // the SDK's error, which is dropped here and never thrown on.
    if (error instanceof NoAccountError) {
      markUsedUp(email, codeHandle);
      provenCodes.set(keyFor(email), { codeId, proof: error.proof });
      throw new NoAccountForEmailError();
    }
    if (error instanceof AccountsError && error.status === 401) {
      countWrongTry(email, codeHandle);
      return null;
    }
    const why = explained(error);
    if (why instanceof TooManyCodeTriesError) markUsedUp(email, codeHandle);
    throw why;
  }
  markUsedUp(email, codeHandle);
  return {
    credential: codeCredential(login.sessionKey.privateKey, login.session),
    subOrganizationId: login.subOrganizationId,
  };
};

// The session the code opens, kept as the console keeps every session (see
// sessionKeyBundle). null when accounts refuses the code; see codeSignIn.
export const credentialForCode = async (args: {
  email: string;
  codeHandle: string;
  code: string;
}): Promise<TurnkeyCredential | null> => (await codeSignIn(args))?.credential ?? null;

// The chain the console's accounts sign up on, and are deployed on.
const SIGN_UP_CHAIN: SupportedChain = 'POLYGON';

// A new account, as sign-up hands it on: its first session and its ids.
interface SignedUp {
  credential: TurnkeyCredential;
  subOrganizationId: string;
  email: string;
}

// Sign-ups whose smart account isn't deployed yet (accounts' deploy at sign-up
// failed, then so did ours), by email, in memory like the proof: another try
// deploys with the same first session instead of signing up again.
const undeployed = new Map<string, SignedUp>();

// How often a deploy already running (409) is waited for before giving up, as
// the mobile app does.
const DEPLOY_WAITS = 3;
// A session with less left than this is not worth deploying with.
const MIN_SESSION_SECONDS = 60;

// POST /api/v2/me/deploy on the sign-up chain. While another deploy runs (409),
// waits as long as accounts says (at most 10 s) and reads the account again:
// that deploy may have finished it.
const deployAccount = async (session: string): Promise<void> => {
  for (let wait = 0; ; wait += 1) {
    try {
      await deployWallet(accountsSdkConfig(), session, SIGN_UP_CHAIN);
      return;
    } catch (error) {
      if (
        !(error instanceof AccountsError) ||
        error.status !== 409 ||
        wait >= DEPLOY_WAITS
      ) {
        throw error;
      }
      await pause(Math.min(error.retryAfterSeconds ?? 3, 10) * 1000);
      const account = await getMeWithSession(accountsSdkConfig(), session);
      if (account.smartAccount) return;
    }
  }
};

// The sign-up, once its smart account is deployed. Throws AccountNotDeployedError
// (retryable: the sign-up stays kept) when the deploy fails, and a plain error,
// forgetting it, when its session is too near its end to deploy with.
const deployed = async (key: string, signedUp: SignedUp): Promise<SignedUp> => {
  if (signedUp.credential.expiry - Date.now() / 1000 < MIN_SESSION_SECONDS) {
    undeployed.delete(key);
    throw new Error('The sign-up session ended before its account was deployed');
  }
  try {
    await deployAccount(signedUp.credential.session);
  } catch (error) {
    throw new AccountNotDeployedError(errorName(error));
  }
  undeployed.delete(key);
  return signedUp;
};

// Whether a code proved this email has no account, and its sign-up can go on
// (or a sign-up of it waits for its deploy).
export const hasProvenCode = (email: string): boolean =>
  provenCodes.has(keyFor(email)) || undeployed.has(keyFor(email));

// Drops a proven code unused: a console account older than global accounts
// gets no sign-up. A sign-up waiting for its deploy goes too.
export const forgetProvenCode = (email: string): void => {
  provenCodes.delete(keyFor(email));
  undeployed.delete(keyFor(email));
};

// Creates the account with the code that proved the email (POST
// /api/v2/accounts, with a passkey when one was made), and opens its first
// session with the proof's key. accounts deploys its smart account on Polygon;
// when that failed (smartAccount null), the deploy is asked for here before the
// sign-up goes on, since DIMO auth must not rely on an undeployed account's
// signature. The proof is forgotten once accounts answered, whatever it said;
// it is kept for another try when accounts couldn't be reached. Throws, before
// sending anything, without a proven code for the email. Throws
// AccountNotDeployedError when the deploy fails: called again, it retries the
// deploy alone.
export const signUpWithProvenCode = async ({
  email,
  passkey,
}: {
  email: string;
  passkey?: SignupPasskey;
}): Promise<SignedUp> => {
  const key = keyFor(email);
  const waiting = undeployed.get(key);
  if (waiting) return deployed(key, waiting);
  const proven = provenCodes.get(key);
  if (!proven) throw new Error('No proven code for this email');
  let created: Awaited<ReturnType<typeof signUpWithEmail>>;
  try {
    created = await signUpWithEmail(accountsSdkConfig(), {
      email,
      codeId: proven.codeId,
      proof: proven.proof,
      ...(passkey && { passkey }),
      smartAccount: { chain: SIGN_UP_CHAIN },
    });
  } catch (error) {
    if (error instanceof AccountsError) provenCodes.delete(key);
    throw error;
  }
  provenCodes.delete(key);
  if (!created.session) throw new Error('The sign-up opened no session');
  const signedUp: SignedUp = {
    credential: codeCredential(proven.proof.sessionKey.privateKey, created.session),
    subOrganizationId: created.account.subOrganizationId,
    email: created.account.email,
  };
  if (created.account.smartAccount) return signedUp;
  undeployed.set(key, signedUp);
  return deployed(key, signedUp);
};
