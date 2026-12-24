'use client';
import type { SignupPasskey } from '@dimo-network/transactions/accounts';
import { getDimoChallenge, getDimoToken } from '@/actions/dimoAuth';
import { saveToken } from '@/actions/user';
import { completeUserData, createNewUser } from '@/app/sign-up/actions';
import { SignUpRefusedError } from '@/app/sign-up/signUpResult';
import config from '@/config';
import { getTurnkeyClient, getTurnkeyWalletAddress } from '@/services/turnkey';
import { getKernelAccount } from '@/services/zerodev';
import { readSession, writeSession } from '@/utils/globalAccountSession';
import {
  EMAIL_CODE_SESSION_SECONDS,
  PASSKEY_SESSION_SECONDS,
} from '@/config/sessionLengths';
import { startConsoleSession } from '@/utils/consoleSession';
import { isEmpty } from 'lodash';

// The steps of a console sign-in, shared by the sign-in and sign-up pages
// (AuthProvider) and the session-expired dialog (GlobalAccountProvider). They
// call accounts v2 only: email codes, sign-up and GET /v2/me, and Turnkey's
// STAMP_LOGIN for a passkey.

export { EMAIL_CODE_SESSION_SECONDS, PASSKEY_SESSION_SECONDS };

// The account a session signs in to. hasPasskey is GET /v2/me's (or, for a
// sign-up, whether one was made): the session-expired dialog offers it.
export interface ConsoleAccount {
  email: string;
  subOrganizationId: string;
  hasPasskey: boolean;
}

// A Turnkey session key: the bundle, the key it was encrypted to, how long it
// lasts and when the console treats it as expired, and the session's JWT.
// Since Turnkey's current sign-ins the session key is one the console made,
// wrapped as a bundle here (sessionKeyBundle) so every reader of a session
// stays as it was. `session` is Turnkey's session JWT: accounts' /v2/me routes
// take it as Bearer, and the server keeps it for its session check (saveToken).
export interface TurnkeyCredential {
  credentialBundle: string;
  privateKey: string;
  sessionSeconds: number;
  expiry: number;
  session: string;
}

// A sign-in's session and account, and whether the account's smart account is
// deployed (ensureAccountDeployed deploys it before DIMO's challenge).
export interface SignedInAccount {
  credential: TurnkeyCredential;
  account: ConsoleAccount;
  deployed: boolean;
}

// The SDK's flows load when a sign-in needs them, not with every page that can
// renew a session.
const emailCodes = () => import('@/services/emailCodeSession');
const accountSessions = () => import('@/services/accountSession');

// Nothing for a deployed account; otherwise POST /v2/me/deploy with the
// session, bounded (accountDeploy.ensureDeployed). Throws
// AccountNotDeployedError when that fails.
export const ensureAccountDeployed = async (
  session: string,
  deployed: boolean,
): Promise<void> => {
  if (deployed) return;
  const { ensureDeployed } = await import('@/services/accountDeploy');
  await ensureDeployed(session, deployed);
};

// Passkey sign-in: STAMP_LOGIN against the parent org with the browser's
// passkey prompt (no email, no lookup), then the account its session belongs
// to (GET /v2/me). Throws UnknownPasskeyError for a passkey that isn't a DIMO
// account's, AccountNeedsSupportError for one whose account only developer
// support can sign in (no account row for it among them), and the prompt's
// NotAllowedError as it came.
export const passkeySignIn = async (): Promise<SignedInAccount> => {
  const { accountForPasskeySession, passkeySession } = await accountSessions();
  const credential = await passkeySession();
  const { deployed, ...account } = await accountForPasskeySession(credential.session);
  return { credential, account, deployed };
};

// Emails a 6-digit code; the id goes back with the code. The id is the code's
// handle (emailCodeSession): accounts' v2 code id, and the target the code is
// sealed to in the browser.
export const sendEmailCode = async (email: string): Promise<string> => {
  const { requestCode } = await emailCodes();
  return requestCode(email);
};

// The code's session and the sub-organization it signed in to, which the
// session-expired dialog checks is its account's. null when accounts refuses
// the code.
export const emailCodeCredential = async ({
  email,
  otpId,
  otp,
}: {
  email: string;
  otpId: string;
  otp: string;
}): Promise<{ credential: TurnkeyCredential; subOrganizationId: string } | null> => {
  const { codeSignIn } = await emailCodes();
  return codeSignIn({ email, codeHandle: otpId, code: otp });
};

// An existing email: the code's session, then the account it belongs to (GET
// /v2/me), under the email as typed (the console account was made with it).
// null when accounts refuses the code. Throws NoAccountForEmailError for a
// right code and an email with no account: sign it up (emailCodeSignUp).
export const emailCodeSignIn = async ({
  email,
  otpId,
  otp,
}: {
  email: string;
  otpId: string;
  otp: string;
}): Promise<SignedInAccount | null> => {
  const { codeSignIn } = await emailCodes();
  const signedIn = await codeSignIn({ email, codeHandle: otpId, code: otp });
  if (!signedIn) return null;
  const { accountForSession } = await accountSessions();
  const { subOrganizationId, hasPasskey, deployed } = await accountForSession(
    signedIn.credential.session,
  );
  return {
    credential: signedIn.credential,
    account: { email, subOrganizationId, hasPasskey },
    deployed,
  };
};

// A new email, after its code proved it has no account: the account and its
// first session (POST /api/v2/accounts), with the passkey when one was made.
export const emailCodeSignUp = async ({
  email,
  passkey,
}: {
  email: string;
  passkey?: SignupPasskey;
}): Promise<SignedInAccount> => {
  const { signUpWithProvenCode } = await emailCodes();
  const { credential, subOrganizationId, deployed } = await signUpWithProvenCode(
    passkey ? { email, passkey } : { email },
  );
  return {
    credential,
    account: { email, subOrganizationId, hasPasskey: !!passkey },
    deployed,
  };
};

// Whether a code proved this email has no account (its sign-up can go on).
export const hasProvenCode = async (email: string): Promise<boolean> =>
  (await emailCodes()).hasProvenCode(email);

// Drops it unused: a console account older than global accounts.
export const forgetProvenCode = async (email: string): Promise<void> =>
  (await emailCodes()).forgetProvenCode(email);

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
  credential: Pick<TurnkeyCredential, 'credentialBundle' | 'privateKey' | 'session'>;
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
      credential.session,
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
    hasPasskey: account.hasPasskey,
  });
};

// The server cookies (the DIMO token, and the Turnkey session JWT for the
// server's session check), then the shared session. `beforeWrite` runs between
// the two, for the sign-in page's cache reset.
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
  // As renewConsoleSession: the cookies last what the key has left, counted
  // now, after the deploy and any retry, so they can't outlive it.
  const secondsLeft = Math.min(
    credential.sessionSeconds,
    credential.expiry - Math.floor(Date.now() / 1000),
  );
  await saveToken(accessToken, secondsLeft, credential.session);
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
      // As storeConsoleSession: the new sign-in's JWT, for the server's check.
      { state, signedChallenge, sessionSeconds, accountSession: credential.session },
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
