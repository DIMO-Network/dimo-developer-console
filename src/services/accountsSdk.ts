import type { SdkConfig } from '@dimo-network/transactions/accounts';
import { jwtDecode } from 'jwt-decode';

// The SDK's settings for accounts v2, in the browser and on the server.
// NEXT_PUBLIC_GA_API is accounts' origin (the SDK adds /api/v2). The console
// uses no dauth or directory. The parent org is the one passkey sign-in stamps
// STAMP_LOGIN against. `timeoutMs` bounds each request (the server's check).
export const accountsSdkConfig = ({
  timeoutMs,
}: { timeoutMs?: number } = {}): SdkConfig => ({
  accountsUrl: process.env.NEXT_PUBLIC_GA_API!,
  dauthUrl: '',
  directoryUrl: '',
  turnkeyParentOrgId: process.env.NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID!,
  turnkeyApiBaseUrl: process.env.NEXT_PUBLIC_TURNKEY_API_BASE_URL || undefined,
  rpcUrls: {},
  ...(timeoutMs !== undefined && {
    fetchImpl: (input: RequestInfo | URL, init?: RequestInit) =>
      fetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) }),
  }),
});

// Whether passkey sign-in can work: it stamps STAMP_LOGIN against the parent
// org (NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID). Without it the screens offer no
// passkey sign-in (a passkey made at sign-up needs only the rpId).
export const passkeySignInConfigured = (): boolean =>
  !!process.env.NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID;

// When a Turnkey session JWT says the session ends, in seconds; null when it
// doesn't say. Read, not verified: the console only uses it to end its own
// session no later than Turnkey's.
export const sessionTokenEnd = (token: string): number | null => {
  try {
    const { exp } = jwtDecode(token);
    return typeof exp === 'number' ? exp : null;
  } catch {
    return null;
  }
};
