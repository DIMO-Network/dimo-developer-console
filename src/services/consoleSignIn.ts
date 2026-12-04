'use client';
import { getDimoChallenge, getDimoToken } from '@/actions/dimoAuth';
import { saveToken } from '@/actions/user';
import { completeUserData, createNewUser } from '@/app/sign-up/actions';
import { SignUpRefusedError } from '@/app/sign-up/signUpResult';
import { passkeyClient } from '@/config/turnkey';
import config from '@/config';
import type { CodeAccount } from '@/services/emailCodeSession';
import { sessionKeyBundle } from '@/services/sessionKeyBundle';
import { getTurnkeyClient, getTurnkeyWalletAddress } from '@/services/turnkey';
import { getKernelAccount } from '@/services/zerodev';
import { readSession, writeSession } from '@/utils/globalAccountSession';
import {
  EMAIL_CODE_SESSION_SECONDS,
  PASSKEY_SESSION_SECONDS,
} from '@/config/sessionLengths';
import { startConsoleSession } from '@/utils/consoleSession';
import { generateP256KeyPair } from '@turnkey/crypto';
import { isEmpty } from 'lodash';

// The steps of a console sign-in, shared by the sign-in page (AuthProvider)
// and the session-expired dialog (GlobalAccountProvider).

export { EMAIL_CODE_SESSION_SECONDS, PASSKEY_SESSION_SECONDS };

// did and hasPasskey are set only for an account that moved to accounts v2 (it
// has a DID), from its code sign-in: the v1 lookup, which answers both for
// every other account, answers "no account" for it.
export interface ConsoleAccount {
  email: string;
  subOrganizationId: string;
  did?: string;
  hasPasskey?: boolean;
}

// What the session keeps of an account that moved; nothing for any other, so
// a v1 account's session is as it always was.
const movedFields = ({ did, hasPasskey }: ConsoleAccount) =>
  did ? { did, hasPasskey: hasPasskey === true } : {};

// A Turnkey session key: the bundle, the key it was encrypted to, how long it
// lasts and when the console treats it as expired. Since Turnkey's current
// sign-ins the session key is one the console made, wrapped as a bundle here
// (sessionKeyBundle) so every reader of a session stays as it was.
export interface TurnkeyCredential {
  credentialBundle: string;
  privateKey: string;
  sessionSeconds: number;
  expiry: number;
}

const nowInSeconds = () => Math.ceil(Date.now() / 1000);

// The browser's passkey prompt: one stamp of STAMP_LOGIN makes a key of the
// console's own the session's API key (the legacy read-write session had
// Turnkey make one and send it back in a bundle). Counted from before the
// prompt, so the console never thinks the key lives longer than it does.
export const passkeyCredential = async (
  subOrganizationId: string,
): Promise<TurnkeyCredential | null> => {
  const key = generateP256KeyPair();
  const expiry = nowInSeconds() + PASSKEY_SESSION_SECONDS;
  const { session } = await passkeyClient.stampLogin({
    organizationId: subOrganizationId,
    // Compressed: the form the stamper signs with, and Turnkey keeps API keys in.
    publicKey: key.publicKey,
    // A window in seconds, not a point in time: the key lasts as long as the
    // console session.
    expirationSeconds: String(PASSKEY_SESSION_SECONDS),
    // As the read-write session did: other sessions of the user stay.
    invalidateExisting: false,
  });
  if (isEmpty(session)) return null;
  return {
    ...sessionKeyBundle(key.privateKey),
    sessionSeconds: PASSKEY_SESSION_SECONDS,
    expiry,
  };
};

// The SDK's email-code flow loads when a code is asked for, not with every page
// that can renew a session.
const emailCodes = () => import('@/services/emailCodeSession');

// Emails a 6-digit code; the id goes back with the code. The id is the code's
// handle (emailCodeSession): accounts' v2 code id, and the target the code is
// sealed to in the browser.
export const sendEmailCode = async (email: string): Promise<string> => {
  const { requestCode } = await emailCodes();
  return requestCode(email);
};

// null when accounts refuses the code.
export const emailCodeCredential = async ({
  email,
  otpId,
  otp,
}: {
  email: string;
  otpId: string;
  otp: string;
}): Promise<TurnkeyCredential | null> => {
  const { credentialForCode } = await emailCodes();
  return credentialForCode({ email, codeHandle: otpId, code: otp });
};

// The code's session and the account it signed in to (CodeAccount), which
// stands in for the v1 lookup's answer when that hides the account (it moved
// to accounts v2). null when accounts refuses the code.
export const emailCodeSignIn = async ({
  email,
  otpId,
  otp,
}: {
  email: string;
  otpId: string;
  otp: string;
}): Promise<{ credential: TurnkeyCredential; account: CodeAccount } | null> => {
  const { codeSignIn } = await emailCodes();
  const signedIn = await codeSignIn({ email, codeHandle: otpId, code: otp });
  return signedIn && { credential: signedIn.credential, account: signedIn.account };
};

// The account's smart wallet, opened with the new session key.
const smartWallet = async (
  { subOrganizationId }: ConsoleAccount,
  credential: Pick<TurnkeyCredential, 'credentialBundle' | 'privateKey'>,
) => {
  const client = getTurnkeyClient({
    authKey: credential.credentialBundle,
    eKey: credential.privateKey,
  });
  const walletAddress = await getTurnkeyWalletAddress({
    subOrganizationId: subOrganizationId,
    client: client,
  });
  return getKernelAccount({
    subOrganizationId: subOrganizationId,
    walletAddress: walletAddress,
    client: client,
  });
};

// Signs DIMO's challenge with the account's smart wallet for a DIMO token, and
// creates or completes the console account when it needs it.
export const signIntoDimo = async ({
  account,
  credential,
  existsOnDevConsole,
  currentWalletValue,
}: {
  account: ConsoleAccount;
  credential: Pick<TurnkeyCredential, 'credentialBundle' | 'privateKey'>;
  existsOnDevConsole: boolean;
  currentWalletValue?: `0x${string}` | null;
}) => {
  const { email } = account;
  const kernelAccount = await smartWallet(account, credential);

  const { challenge, state } = await getDimoChallenge({
    address: kernelAccount.address,
    domain: `${config.frontendUrl}sign-in`,
    clientId: 'developer-platform',
  });

  const signedChallenge = await kernelAccount.signMessage({
    message: challenge,
  });

  const token = await getDimoToken({
    state: state,
    signedChallenge: signedChallenge,
    clientId: 'developer-platform',
    domain: `${config.frontendUrl}sign-in`,
  });

  if (isEmpty(token)) {
    throw new Error('Could not login to Dimo');
  }

  if (!existsOnDevConsole) {
    const created = await createNewUser(
      {
        name: email,
        email: email,
        address: kernelAccount.address,
        auth: 'credentials',
        auth_login: email,
      },
      token.access_token,
    );
    if (!created.ok) throw new SignUpRefusedError(created.reason);
  }

  if (existsOnDevConsole && currentWalletValue !== kernelAccount.address) {
    const completed = await completeUserData(
      {
        email: email,
        address: kernelAccount.address,
      },
      token.access_token,
    );
    if (!completed.ok) throw new SignUpRefusedError(completed.reason);
  }

  return { token, newWalletAddress: kernelAccount.address };
};

// The one session every tab shares (they hear of it), for an account and its
// new key.
const writeConsoleSession = (account: ConsoleAccount, credential: TurnkeyCredential) => {
  startConsoleSession(account.subOrganizationId);
  writeSession({
    email: account.email,
    role: 'owner',
    subOrganizationId: account.subOrganizationId,
    token: credential.credentialBundle,
    expiry: credential.expiry,
    eKey: credential.privateKey,
    ...movedFields(account),
  });
};

// The server cookie, then the shared session. `beforeWrite` runs between the
// two, for the sign-in page's cache reset. An account that moved to accounts
// v2 says so to the server, whose session check can't find it with the v1
// lookup (saveToken).
export const storeConsoleSession = async ({
  account,
  credential,
  accessToken,
  beforeWrite,
}: {
  account: ConsoleAccount;
  credential: TurnkeyCredential;
  accessToken: string;
  beforeWrite?: () => void;
}) => {
  if (account.did) {
    await saveToken(accessToken, credential.sessionSeconds, { moved: true });
  } else {
    await saveToken(accessToken, credential.sessionSeconds);
  }
  beforeWrite?.();
  writeConsoleSession(account, credential);
};

const REQUEST_TIMEOUT_MS = 30_000;

class RouteError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

// The session cookie belongs to another account, though this tab's shared
// session is still this account's (that sign-in stopped before storing its
// session). Renewing can't fix it; signing out can.
export class SignedInElsewhereError extends Error {
  constructor() {
    super('Another account holds the session cookie');
    this.name = 'SignedInElsewhereError';
  }
}

// A JSON request to the console's own /api/auth routes. It stops on `signal`
// (the dialog closed or the tab is leaving), at once if that already happened,
// or after `timeoutMs`: a response that arrives after that is discarded,
// cookie and all.
const postJson = async <T>(
  path: string,
  body: unknown,
  {
    signal,
    method = 'POST',
    timeoutMs = REQUEST_TIMEOUT_MS,
  }: { signal?: AbortSignal; method?: 'POST' | 'DELETE'; timeoutMs?: number } = {},
): Promise<T> => {
  const controller = new AbortController();
  const stop = () => controller.abort();
  if (signal?.aborted) stop();
  const timer = setTimeout(stop, timeoutMs);
  signal?.addEventListener('abort', stop);
  try {
    const response = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new RouteError(
        `${method} ${path} failed with ${response.status}`,
        response.status,
      );
    }
    return (await response.json()) as T;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
};

// Starts a new session for an account whose session expired, without leaving
// the page: the account exists and is linked, so it is DIMO's challenge, the
// cookie and the shared session. A page other than /sign-in can't run the
// sign-in's server actions once the cookie is gone (the proxy answers them
// with a 401), so the server steps go through /api/auth/*, outside the proxy.
// Returns false, writing nothing, when the shared session stopped being this
// account's while it ran (another tab signed out, or in as someone else); a
// cookie it set by then is taken back, unless another sign-in replaced it.
// Throws SignedInElsewhereError when another account holds the cookie while
// the shared session is still this account's.
export const renewConsoleSession = async ({
  account,
  credential,
  signal,
}: {
  account: ConsoleAccount;
  credential: TurnkeyCredential;
  signal?: AbortSignal;
}): Promise<boolean> => {
  const stillThisAccount = () =>
    !signal?.aborted && readSession()?.subOrganizationId === account.subOrganizationId;
  // The cookie lasts as long as the key, which may be part used (a retry).
  // Counted when the cookie is asked for, after the slow steps, so it can't
  // outlive the key.
  const secondsLeft = () =>
    Math.min(
      credential.sessionSeconds,
      credential.expiry - Math.floor(Date.now() / 1000),
    );
  if (secondsLeft() <= 0) throw new Error('The session key has expired');

  const kernelAccount = await smartWallet(account, credential);
  const { challenge, state } = await postJson<{ challenge: string; state: string }>(
    '/api/auth/challenge',
    { address: kernelAccount.address },
    { signal },
  );
  const signedChallenge = await kernelAccount.signMessage({ message: challenge });

  if (!stillThisAccount()) return false;
  const sessionSeconds = secondsLeft();
  if (sessionSeconds <= 0) throw new Error('The session key has expired');
  let cookie: string;
  try {
    ({ cookie } = await postJson<{ cookie: string }>(
      '/api/auth/session',
      // As storeConsoleSession: the server's check of the new cookie can't
      // find an account that moved with the v1 lookup.
      account.did
        ? { state, signedChallenge, sessionSeconds, moved: true }
        : { state, signedChallenge, sessionSeconds },
      { signal },
    ));
  } catch (error) {
    // 409: another account's cookie is set and was left alone. Expected when
    // that account signed in meanwhile and the shared session says so.
    if (error instanceof RouteError && error.status === 409) {
      if (!stillThisAccount()) return false;
      throw new SignedInElsewhereError();
    }
    throw error;
  }

  if (!stillThisAccount()) {
    // Best effort, and not tied to `signal`: it runs because things changed.
    // Only this exact cookie: one another sign-in set since stays.
    await postJson('/api/auth/session', { cookie }, { method: 'DELETE' }).catch(
      () => undefined,
    );
    return false;
  }
  writeConsoleSession(account, credential);
  return true;
};

// The server half of a sign-out the user chose, with or without a session
// cookie (POST /api/auth/signout). Throws when it didn't happen, after 10 s at
// most, so a stalled request can't hold up the sign-out.
export const signOutOnServer = async (): Promise<void> => {
  await postJson('/api/auth/signout', {}, { timeoutMs: 10_000 });
};
