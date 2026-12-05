'use client';
import {
  AccountsError,
  addPasskeys,
  getMeWithSession,
  loginWithPasskeySession,
  TurnkeyError,
  type StampedRequest,
} from '@dimo-network/transactions/accounts';
import { generateP256KeyPair } from '@turnkey/crypto';
import { WebauthnStamper } from '@turnkey/sdk-browser';
import { turnkeyConfig } from '@/config/turnkey';
import { PASSKEY_SESSION_SECONDS } from '@/config/sessionLengths';
import {
  accountsSdkConfig,
  passkeySignInConfigured,
  sessionTokenEnd,
} from '@/services/accountsSdk';
import { captureException } from '@sentry/nextjs';
import type { TurnkeyCredential } from '@/services/consoleSignIn';
import {
  AccountNeedsSupportError,
  NoAccountForPasskeyError,
  PasskeyNotConfiguredError,
  PasskeySignInRefusedError,
  TooManyCodeTriesError,
  UnknownPasskeyError,
} from '@/services/emailCodeErrors';
import { explained } from '@/services/emailCodeSession';
import { sessionKeyBundle } from '@/services/sessionKeyBundle';

// Sessions on accounts v2 that aren't an emailed code's (the passkey's), what
// accounts says about the account a session belongs to, and the passkey
// recovery that session makes. Loaded with the SDK when a step needs it.

// Counted up, so the console never thinks the key lives longer than it does.
const nowInSeconds = () => Math.ceil(Date.now() / 1000);

let configErrorReported = false;

// Passkey sign-in, Turnkey's way: the browser's passkey prompt stamps one
// STAMP_LOGIN against the parent organization, which finds the passkey's
// account and makes a key of the console's own its session's API key, for
// PASSKEY_SESSION_SECONDS from before the prompt (or until Turnkey's JWT ends,
// if sooner). No email and no lookup first. Throws UnknownPasskeyError for a
// passkey Turnkey doesn't know (401, 404), TooManyCodeTriesError for too many
// requests (429), PasskeySignInRefusedError for any other 4xx,
// PasskeyNotConfiguredError, before the prompt, without the parent org setting,
// and the prompt's NotAllowedError or an outage (5xx) as they came.
export const passkeySession = async (): Promise<TurnkeyCredential> => {
  // No parent org, no STAMP_LOGIN that can work: stop before the prompt, and
  // say so once (Turnkey's 4xx would not name the setting).
  if (!passkeySignInConfigured()) {
    const error = new PasskeyNotConfiguredError();
    if (!configErrorReported) {
      configErrorReported = true;
      captureException(error);
    }
    throw error;
  }
  const key = generateP256KeyPair();
  const started = nowInSeconds();
  let session: string;
  try {
    ({ session } = await loginWithPasskeySession(
      accountsSdkConfig(),
      new WebauthnStamper({ rpId: turnkeyConfig.rpId }),
      // Compressed: the form the stamper signs with, and Turnkey keeps API keys in.
      key.publicKey,
    ));
  } catch (error) {
    const status = error instanceof TurnkeyError ? error.status : undefined;
    if (status === 401 || status === 404) throw new UnknownPasskeyError();
    // The SDK's TurnkeyError carries no Retry-After, so no wait can be given.
    if (status === 429) throw new TooManyCodeTriesError();
    if (status !== undefined && status >= 400 && status < 500) {
      throw new PasskeySignInRefusedError(status);
    }
    throw error;
  }
  const expiry = Math.min(
    started + PASSKEY_SESSION_SECONDS,
    sessionTokenEnd(session) ?? Infinity,
  );
  return {
    ...sessionKeyBundle(key.privateKey),
    sessionSeconds: expiry - started,
    expiry,
    session,
  };
};

// Asked again after this long when GET /v2/me answers 429 or an outage.
export const ACCOUNT_RETRY_MS = 500;

// accounts' answers that may pass: too many requests, and an outage.
const mayPass = (error: unknown): boolean =>
  error instanceof AccountsError &&
  (error.status === 429 || (error.status >= 500 && error.status < 600));

// The account a Turnkey session belongs to (GET /api/v2/me, the session as
// Bearer): its email, its sub-organization, whether it has a passkey, and
// whether its smart account is deployed. The session is live (a code was just
// used up, a passkey just stamped), so a 429 or a 5xx is asked once more
// before it is given up on; then it is TooManyCodeTriesError or
// EmailCodeUnavailableError (see explained). A final 409 (no Retry-After: two
// accounts record the sub-organization) is AccountNeedsSupportError, anything
// else as it came.
export const accountForSession = async (
  session: string,
): Promise<{
  email: string;
  subOrganizationId: string;
  hasPasskey: boolean;
  deployed: boolean;
}> => {
  const read = () => getMeWithSession(accountsSdkConfig(), session);
  let me: Awaited<ReturnType<typeof read>>;
  try {
    try {
      me = await read();
    } catch (error) {
      if (!mayPass(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, ACCOUNT_RETRY_MS));
      me = await read();
    }
  } catch (error) {
    if (
      error instanceof AccountsError &&
      error.status === 409 &&
      error.retryAfterSeconds === undefined
    ) {
      throw new AccountNeedsSupportError();
    }
    throw mayPass(error) ? explained(error) : error;
  }
  const { email, subOrganizationId, hasPasskey, smartAccount } = me;
  return { email, subOrganizationId, hasPasskey, deployed: smartAccount !== null };
};

// accountForSession, for the session passkeySession's STAMP_LOGIN minted
// seconds ago. A 401 there can't be a session that ended: the passkey's
// sub-organization has no account (NoAccountForPasskeyError, developer
// support). A 401 for any other session is left as accountForSession throws it.
export const accountForPasskeySession = async (
  session: string,
): ReturnType<typeof accountForSession> => {
  try {
    return await accountForSession(session);
  } catch (error) {
    if (error instanceof AccountsError && error.status === 401) {
      throw new NoAccountForPasskeyError();
    }
    throw error;
  }
};

// Passkey recovery's last step: the new passkey (CREATE_AUTHENTICATORS_V2) and,
// for an account that had any, the removal of the old ones
// (DELETE_AUTHENTICATORS), both stamped by the session the emailed code
// opened. accounts checks both are for the session's own Turnkey user,
// forwards them and records the new passkey (POST /api/v2/me/passkeys, the
// session as Bearer). An account with no passkeys sends no removal: the field
// is left out, never null, which accounts refuses. A final 409 (no
// Retry-After: passkeys accounts doesn't record, a passkey another account
// records, or two accounts for the sub-organization) is
// AccountNeedsSupportError; a 429 is TooManyCodeTriesError, with accounts' wait.
export const replacePasskeys = async (
  session: string,
  {
    signedCreateAuthenticatorsRequest,
    signedAuthenticatorRemoval,
  }: {
    signedCreateAuthenticatorsRequest: StampedRequest;
    signedAuthenticatorRemoval: StampedRequest | null;
  },
): Promise<void> => {
  try {
    await addPasskeys(
      accountsSdkConfig(),
      session,
      signedAuthenticatorRemoval
        ? { signedCreateAuthenticatorsRequest, signedAuthenticatorRemoval }
        : { signedCreateAuthenticatorsRequest },
    );
  } catch (error) {
    if (!(error instanceof AccountsError)) throw error;
    if (error.status === 409 && error.retryAfterSeconds === undefined) {
      throw new AccountNeedsSupportError();
    }
    if (error.status === 429) throw new TooManyCodeTriesError(error.retryAfterSeconds);
    throw error;
  }
};
