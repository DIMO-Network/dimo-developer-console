import {
  AccountsError,
  getMeWithSession,
  type MeResponse,
} from '@dimo-network/transactions/accounts';
import { accountsSdkConfig } from '@/services/accountsSdk';
import { getUserByToken } from '@/services/user';
import { LoggedUser } from '@/utils/loggedUser';

// Navigations without a fresh session verdict wait on this lookup. Edge stopped the
// middleware at about 25 seconds; a Node function would wait out the client's minutes.
export const ACCOUNT_LOOKUP_TIMEOUT_MS = 25_000;

export type SessionCheck =
  | { status: 'ok' }
  // The session can't be used: it has no account session (one from before the
  // console moved to accounts v2), accounts refuses it (expired, or no account
  // any more), or it is another person's account. The person signs in again.
  | { status: 'ended' }
  | { status: 'unfinished'; missingFlow: string };

// accounts' answers that say the account session is no good, not that accounts
// failed: 401 (a bad or expired session), 403, 404 (no account for it).
const REFUSED = new Set([401, 403, 404]);

const sameEmail = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

// What a session must pass before the proxy remembers it
// (SESSION_VERDICT_COOKIE): console-api knows its user, accounts knows its
// account (GET /api/v2/me with `accountSession`, the Turnkey session JWT of the
// sign-in; ACCOUNT_SESSION_COOKIE) and it is the same person's, and onboarding
// is done. Without a token, the session cookie's. `budgetMs` is one deadline
// for both lookups, which run one after the other; without it, each has its
// own (the proxy waits up to 25 s for accounts).
export const checkSession = async (
  token: string | undefined,
  accountSession: string | undefined,
  budgetMs?: number,
): Promise<SessionCheck> => {
  if (!accountSession) return { status: 'ended' };
  const deadline = budgetMs === undefined ? undefined : Date.now() + budgetMs;
  // Past the deadline nothing more is sent: a request bound to fail at once
  // is only load on the service.
  const left = () => {
    if (deadline === undefined) return undefined;
    const ms = deadline - Date.now();
    if (ms <= 0) throw new Error('The session check ran out of time');
    return ms;
  };
  const user = await getUserByToken(token, left());
  let account: MeResponse;
  try {
    account = await getMeWithSession(
      accountsSdkConfig({ timeoutMs: left() ?? ACCOUNT_LOOKUP_TIMEOUT_MS }),
      accountSession,
    );
  } catch (error) {
    if (error instanceof AccountsError && REFUSED.has(error.status)) {
      return { status: 'ended' };
    }
    throw error;
  }
  if (!sameEmail(account.email, user.email)) return { status: 'ended' };
  const loggedUser = new LoggedUser(user, {
    email: account.email,
    subOrganizationId: account.subOrganizationId,
    emailVerified: account.emailVerified,
    hasPasskey: account.hasPasskey,
  });
  if (!loggedUser.isCompliant) {
    return { status: 'unfinished', missingFlow: loggedUser.missingFlow };
  }
  return { status: 'ok' };
};
