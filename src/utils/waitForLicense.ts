import type { QueryClient } from '@tanstack/react-query';
import * as Sentry from '@sentry/nextjs';
import { gql } from '@/gql';
import { fetchIdentity } from '@/services/identityApi';

// Identity builds its view of licenses from chain events, a few seconds behind
// the chain. A transaction that has a receipt is done, but a read sent right
// after it still answers with the old state, which is how the console ended up
// telling people to refresh the page. This waits for Identity to catch up and
// then refetches every Identity query on screen, so the change appears on its
// own.

const INDEXED_LICENSE = gql(`
  query GetIndexedLicense($tokenId: Int!) {
    developerLicense(by: { tokenId: $tokenId }) {
      tokenId
      alias
    }
  }
`);

export interface IndexedLicense {
  tokenId: number;
  alias?: string | null;
}

/**
 * 'synced': Identity has the change and the queries on screen were refetched.
 * 'pending': it didn't show up within the foreground wait. Polling carries on
 * in the background and refetches when it does, so the caller can close its
 * dialog and say the change is on its way, with nothing for the user to do.
 */
export type LicenseSync = 'synced' | 'pending';

export interface WaitForLicenseOptions {
  /** How long the caller is willing to keep its dialog open. */
  foregroundMs?: number;
  /** How long to keep polling after that before giving up and reporting it. */
  backgroundMs?: number;
  intervalMs?: number;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function waitForLicense(
  queryClient: QueryClient,
  tokenId: number,
  isReady: (license: IndexedLicense | null) => boolean,
  {
    foregroundMs = 20_000,
    backgroundMs = 120_000,
    intervalMs = 1_500,
  }: WaitForLicenseOptions = {},
): Promise<LicenseSync> {
  const deadline = Date.now() + backgroundMs;

  const indexed = (async () => {
    while (Date.now() < deadline) {
      try {
        // Straight to Identity, not through the cache: a cached answer is the
        // stale one this is waiting to see replaced.
        const data = await fetchIdentity(INDEXED_LICENSE, { tokenId });
        if (isReady(data?.developerLicense ?? null)) {
          try {
            // Every key from identityQueryKey starts with 'identity'. Queries on
            // screen refetch now; the rest are marked stale for their next use.
            await queryClient.invalidateQueries({ queryKey: ['identity'] });
          } catch (error) {
            Sentry.captureException(error);
          }
          return true;
        }
      } catch {
        // Not indexed yet (Identity answers "not found"), or a network blip.
        // Either way, ask again.
      }
      await sleep(intervalMs);
    }
    Sentry.captureMessage('[waitForLicense] Identity never caught up', {
      extra: { tokenId, backgroundMs },
    });
    return false;
  })();

  return Promise.race([
    indexed.then((ok): LicenseSync => (ok ? 'synced' : 'pending')),
    sleep(foregroundMs).then((): LicenseSync => 'pending'),
  ]);
}
