'use client';
import {
  AccountsError,
  deployWallet,
  getMeWithSession,
  type SupportedChain,
} from '@dimo-network/transactions/accounts';
import { accountsSdkConfig } from '@/services/accountsSdk';
import { AccountNotDeployedError, errorName } from '@/services/emailCodeErrors';

// The one deploy step of every sign-in and sign-up (AuthProvider), before
// DIMO's challenge: DIMO auth must not rely on a signature from an undeployed
// kernel account. Bounded as the mobile app's deployAccount is.

// The chain the console's accounts sign up on, and are deployed on.
export const ACCOUNT_CHAIN: SupportedChain = 'POLYGON';

// How often a deploy already running (409 with Retry-After) is waited for
// before giving up.
const DEPLOY_WAITS = 3;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// POST /api/v2/me/deploy on ACCOUNT_CHAIN. While another deploy runs (409 with
// Retry-After), waits as long as accounts says (at most 10 s) and reads the
// account again: that deploy may have finished it. A 409 without Retry-After
// is final: accounts sends it when the account can't be deployed on the chain
// (no kernel there, and DIMO's key has left the root) or needs support (more
// than one account matches).
const deployAccount = async (session: string): Promise<void> => {
  for (let wait = 0; ; wait += 1) {
    try {
      await deployWallet(accountsSdkConfig(), session, ACCOUNT_CHAIN);
      return;
    } catch (error) {
      if (
        !(error instanceof AccountsError) ||
        error.status !== 409 ||
        error.retryAfterSeconds === undefined ||
        wait >= DEPLOY_WAITS
      ) {
        throw error;
      }
      await pause(Math.min(error.retryAfterSeconds, 10) * 1000);
      const account = await getMeWithSession(accountsSdkConfig(), session);
      if (account.smartAccount) return;
    }
  }
};

// Nothing for an account that is deployed (`deployed`: GET /v2/me's or
// sign-up's smartAccount was set). Otherwise deploys it with the session.
// Throws AccountNotDeployedError, carrying only the failure's name, code,
// status and Retry-After, when that fails: the caller stops and offers to try
// again, or, when accounts refused it for good, developer support.
export const ensureDeployed = async (
  session: string,
  deployed: boolean,
): Promise<void> => {
  if (deployed) return;
  try {
    await deployAccount(session);
  } catch (error) {
    const answered = error instanceof AccountsError ? error : undefined;
    throw new AccountNotDeployedError(
      errorName(error),
      answered?.status,
      answered?.retryAfterSeconds,
    );
  }
};
