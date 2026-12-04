import {
  AccountsError,
  getMeWithSession,
  UsageError,
  type MeResponse,
} from '@dimo-network/transactions/accounts';
import { accountsSdkConfig } from '@/services/accountsSdk';
import { getUserByToken } from '@/services/user';
import { LoggedUser } from '@/utils/loggedUser';
import { isJwtShaped } from '@/utils/jwtShape';

// Navigations without a fresh session verdict wait on this lookup. Edge stopped the
// middleware at about 25 seconds; a Node function would wait out the client's minutes.
export const ACCOUNT_LOOKUP_TIMEOUT_MS = 25_000;

export type SessionCheck =
  | { status: 'ok' }
  // The session can't be used: it has no account session (one from before the
  // console moved to accounts v2) or one that isn't a JWT, accounts refuses it
  // (expired, malformed, or no account any more), or it is another person's
  // account. The person signs in again.
  | { status: 'ended' }
  | { status: 'unfinished'; missingFlow: string };

// Answers that say the account session is no good, not that accounts failed:
// every 4xx from accounts (a bad, expired or malformed session, no account for
// it) but 429, too many requests, and 404: /v2/me never answers it, so it is
// accounts missing (a rollback, or a deploy out of order), an outage that must
// not sign everyone out; and the SDK's UsageError, refusing to send
// it. Anything else goes to the proxy's error path.
const refusesSession = (error: unknown): boolean =>
  error instanceof UsageError ||
  (error instanceof AccountsError &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 429 &&
    error.status !== 404);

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
  if (!accountSession || !isJwtShaped(accountSession)) return { status: 'ended' };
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
    if (refusesSession(error)) return { status: 'ended' };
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
