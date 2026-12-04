'use client';
import {
  getMeWithSession,
  loginWithPasskeySession,
  TurnkeyError,
} from '@dimo-network/transactions/accounts';
import { generateP256KeyPair } from '@turnkey/crypto';
import { WebauthnStamper } from '@turnkey/sdk-browser';
import { turnkeyConfig } from '@/config/turnkey';
import { PASSKEY_SESSION_SECONDS } from '@/config/sessionLengths';
import { accountsSdkConfig, sessionTokenEnd } from '@/services/accountsSdk';
import type { TurnkeyCredential } from '@/services/consoleSignIn';
import { UnknownPasskeyError } from '@/services/emailCodeErrors';
import { sessionKeyBundle } from '@/services/sessionKeyBundle';

// Sessions on accounts v2 that aren't an emailed code's: the passkey's, and
// what accounts says about the account a session belongs to. Loaded with the
// SDK when a sign-in needs it.

// Counted up, so the console never thinks the key lives longer than it does.
const nowInSeconds = () => Math.ceil(Date.now() / 1000);

// Passkey sign-in, Turnkey's way: the browser's passkey prompt stamps one
// STAMP_LOGIN against the parent organization, which finds the passkey's
// account and makes a key of the console's own its session's API key, for
// PASSKEY_SESSION_SECONDS from before the prompt (or until Turnkey's JWT ends,
// if sooner). No email and no lookup first. Throws UnknownPasskeyError for a
// passkey Turnkey doesn't know (4xx), and the prompt's NotAllowedError or an
// outage (5xx) as they came.
export const passkeySession = async (): Promise<TurnkeyCredential> => {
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
    if (
      error instanceof TurnkeyError &&
      error.status !== undefined &&
      error.status >= 400 &&
      error.status < 500
    ) {
      throw new UnknownPasskeyError();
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

// The account a Turnkey session belongs to (GET /api/v2/me, the session as
// Bearer): its email, its sub-organization, and whether it has a passkey.
export const accountForSession = async (
  session: string,
): Promise<{ email: string; subOrganizationId: string; hasPasskey: boolean }> => {
  const { email, subOrganizationId, hasPasskey } = await getMeWithSession(
    accountsSdkConfig(),
    session,
  );
  return { email, subOrganizationId, hasPasskey };
};
