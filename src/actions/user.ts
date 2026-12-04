'use server';
import { existUserByEmailOrAddress, getUserByToken } from '@/services/user';
import { recoverPasskey } from '@/services/globalAccount';
import { TSignedRequest } from '@turnkey/http';
import { cookies } from 'next/headers';
import { cookieName } from '@/services/dimoDevAPI';
import config from '@/config';
import { reportUnexpected, withoutRequestDetails } from '@/utils/upstreamErrors';
import {
  ACCOUNT_SESSION_COOKIE,
  decodeJwtToken,
  SESSION_VERDICT_COOKIE,
  SESSION_VERDICT_MAX_AGE,
  sessionVerdictFor,
} from '@/utils/middlewareUtils';
import { checkSession } from '@/services/sessionCheck';
import { ACTIVE_TEAM_COOKIE, INVITE_TOKEN_COOKIE } from '@/utils/teamCookies';

export const getUser = async () => {
  try {
    return await getUserByToken();
  } catch (error) {
    reportUnexpected(error);
    return null;
  }
};

export const existUserEmailOrAddress = async (address: string | null) => {
  return existUserByEmailOrAddress(address);
};

// Whether the console has an account for this email, and its wallet: what a
// sign-in needs to make or complete it (signIntoDimo). console-api only. Takes
// the email and nothing else: an email code's proof never comes here.
export const getConsoleUser = async (
  email: string,
): Promise<{ exists: boolean; currentWallet: `0x${string}` | null }> => {
  if (typeof email !== 'string' || !email) throw new Error('An email is required');
  const { existItem, currentWallet } = await existUserByEmailOrAddress(email);
  return { exists: existItem === true, currentWallet: currentWallet ?? null };
};

// Passkey recovery's last step (recoverPasskey). What it throws carries no
// request details: Next logs it, and the body holds the email and the stamps.
export const saveRecoveredPasskey = async (recovery: {
  email: string;
  signedCreateAuthenticatorsRequest: TSignedRequest;
  signedAuthenticatorRemoval: TSignedRequest | null;
}) => {
  await withoutRequestDetails(recoverPasskey(recovery));
  return true;
};

// How long a sign-in waits for the session check below before leaving it to
// the proxy.
const SIGN_IN_CHECK_BUDGET_MS = 3_000;

// The proxy's check (src/proxy.ts), run as the session starts: the token
// verifies and passes checkSession, within the budget. Anything else, a
// failure included, is a no: the proxy then checks as it always has.
const passesSessionCheck = async (
  token: string,
  accountSession: string,
): Promise<boolean> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const outOfTime = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), SIGN_IN_CHECK_BUDGET_MS);
  });
  // One deadline from the start: the token check (which may fetch the key
  // set) and both lookups all come out of the same 3 s.
  const deadline = Date.now() + SIGN_IN_CHECK_BUDGET_MS;
  const check = (async () => {
    await decodeJwtToken(token);
    const result = await checkSession(token, accountSession, deadline - Date.now());
    return result.status === 'ok';
  })().catch(() => false);
  try {
    return await Promise.race([check, outOfTime]);
  } finally {
    clearTimeout(timer);
  }
};

// Starts the server session: the DIMO token (the session cookie) and
// `accountSession`, the Turnkey session JWT of the same sign-in, which the
// proxy's check sends to accounts' GET /api/v2/me (ACCOUNT_SESSION_COOKIE).
// Both last `sessionExpiration` seconds, as the session key does. Never the
// session key or an email code's proof: only the JWT comes here.
export const saveToken = async (
  token: string,
  sessionExpiration: number,
  accountSession: string,
) => {
  if (typeof accountSession !== 'string' || !accountSession) {
    throw new Error('A session needs its account session');
  }
  const userCookies = await cookies();
  // Only server code reads them. Lax keeps them off cross-site POSTs, while
  // the console's own pages and the sign-in redirect still carry them. Path
  // "/": the proxy checks every path, so both must reach every one. Secure
  // everywhere but local development (http://localhost).
  const options = {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.frontendUrl.startsWith('https:'),
    path: '/',
  } as const;
  userCookies.set(cookieName, token, { ...options, maxAge: sessionExpiration });
  userCookies.set(ACCOUNT_SESSION_COOKIE, accountSession, {
    ...options,
    maxAge: sessionExpiration,
  });
  // The proxy checks a new session once, then remembers it for this token.
  // Unremembered, the page after sign-in, its prefetches and its data requests
  // (about ten at once) each ran the check, one of them taking 2.6 s. Checked
  // once here, they all go straight through.
  if (await passesSessionCheck(token, accountSession)) {
    userCookies.set(SESSION_VERDICT_COOKIE, await sessionVerdictFor(token), {
      ...options,
      maxAge: SESSION_VERDICT_MAX_AGE,
    });
  }
};

// A session that ended on its own (it expired): the next sign-in decides
// whether the active team and a pending invite still apply (startConsoleSession).
export const endSession = async () => {
  const userCookies = await cookies();
  userCookies.delete(cookieName);
  userCookies.delete(ACCOUNT_SESSION_COOKIE);
  userCookies.delete(SESSION_VERDICT_COOKIE);
  return true;
};

export const signOut = async () => {
  const userCookies = await cookies();
  userCookies.delete(cookieName);
  userCookies.delete(ACCOUNT_SESSION_COOKIE);
  userCookies.delete(SESSION_VERDICT_COOKIE);
  // Contracts C4: sign-out also forgets the active team and a pending invite.
  userCookies.delete(ACTIVE_TEAM_COOKIE);
  userCookies.delete(INVITE_TOKEN_COOKIE);
  return true;
};
