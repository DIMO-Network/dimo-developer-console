// Why an emailed code couldn't be sent or checked, when it isn't the code that
// was wrong (that answers null). Kept apart from emailCodeSession, which loads
// the SDK, so the code screens can tell them apart without loading it.

// accounts sends a second code to an email no sooner than this after the last
// (V2_EMAIL_CODE_MIN_INTERVAL_SECONDS): one asked for sooner is answered with a
// decoy and never sent, so the code in the inbox stops being the one checked.
export const CODE_RESEND_SECONDS = 30;

// 429: too many wrong codes for this email, or too many requests (accounts', or
// Turnkey's on a passkey sign-in). Retry-After, when accounts gave one, says
// how long.
export class TooManyCodeTriesError extends Error {
  constructor(readonly retryAfterSeconds?: number) {
    super('Too many email code tries; wait before trying again');
    this.name = 'TooManyCodeTriesError';
  }
}

// accounts' code routes can't serve now: not deployed (404), or Turnkey or the
// database unavailable (502, 503, 504).
export class EmailCodeUnavailableError extends Error {
  constructor(readonly status: number) {
    super(`Email codes are unavailable (HTTP ${status})`);
    this.name = 'EmailCodeUnavailableError';
  }
}

// The code was right, and accounts has no account for the email (its 404
// not_found on /v2/login/email): a new person signs up with that code
// (signUpWithProvenCode), whose proof emailCodeSession keeps. This error
// carries nothing of the proof, which holds the session's private key, and no
// cause, so it is safe to report, log or hand on.
export class NoAccountForEmailError extends Error {
  constructor() {
    super('No account for this email');
    this.name = 'NoAccountForEmailError';
  }
}

// accounts won't go on with this account until developer support sorts it out:
// a final 409 (no Retry-After) from /v2/login/email (legacy accounts for the
// email, or a Turnkey sub-org it won't take over), GET /v2/me (two accounts
// record the sub-org) or POST /v2/me/passkeys. Not a wrong code, and trying
// again can't help. It carries no cause, so it is safe to report.
export class AccountNeedsSupportError extends Error {
  constructor() {
    super('This account needs developer support to sign in');
    this.name = 'AccountNeedsSupportError';
  }
}

// GET /v2/me answered 401 to a passkey session STAMP_LOGIN minted seconds ago:
// the passkey's sub-org has no account row. Developer support, like its parent;
// its own name keeps it apart in reports, since accounts and the console on
// different Turnkey orgs looks the same.
export class NoAccountForPasskeyError extends AccountNeedsSupportError {
  constructor() {
    super();
    this.message = "No account for the passkey's sub-organization";
    this.name = 'NoAccountForPasskeyError';
  }
}

// A sign-up accounts refused as existing (POST /v2/accounts answered 409),
// though the email's code had just proved it had no account: an earlier try
// whose answer was lost, or another tab. The proof is forgotten, and a fresh
// code signs in to that account. `again`: the same email was proven to have no
// account and refused as existing a second time, which developer support has
// to look at. Like NoAccountForEmailError, it carries nothing of the proof.
export class SignUpConflictError extends Error {
  constructor(readonly again: boolean) {
    super('An account already exists for this email');
    this.name = 'SignUpConflictError';
  }
}

// A passkey Turnkey doesn't know (STAMP_LOGIN against the parent org answered
// 401 or 404): not a DIMO account's passkey.
export class UnknownPasskeyError extends Error {
  constructor() {
    super('This passkey is not a DIMO account passkey');
    this.name = 'UnknownPasskeyError';
  }
}

// A passkey sign-in Turnkey refused for another reason (STAMP_LOGIN answered a
// 4xx other than 401, 404 and 429): a clock-skewed stamp, or a wrong parent org
// setting. Not the passkey's fault, so the screens report it. It carries the
// status only, never Turnkey's message or a cause, which can echo the request.
export class PasskeySignInRefusedError extends Error {
  constructor(readonly status: number) {
    super(`Turnkey refused the passkey sign-in (HTTP ${status})`);
    this.name = 'PasskeySignInRefusedError';
  }
}

// Passkey sign-in without its setting: NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID, the
// parent org STAMP_LOGIN goes to, is empty. A deployment's mistake, not a
// passkey Turnkey doesn't know (UnknownPasskeyError); passkeySession throws it
// before any prompt and reports it once, so the screens don't report it again.
export class PasskeyNotConfiguredError extends Error {
  constructor() {
    super(
      'Passkey sign-in is not configured: NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID (the parent Turnkey org) is empty',
    );
    this.name = 'PasskeyNotConfiguredError';
  }
}

// A signed-in or signed-up account whose smart account isn't deployed, and
// whose deploy (POST /v2/me/deploy, accountDeploy.ensureDeployed) failed. The
// sign-in goes no further, since DIMO auth must not rely on an undeployed
// account's signature; AuthProvider's retryDeploy tries the deploy again with
// the same session. `reason` is the failure's name, code and status
// (errorName), nothing else; `status` is accounts' HTTP status, when it
// answered, and `retryAfterSeconds` its Retry-After, when it gave one.
export class AccountNotDeployedError extends Error {
  constructor(
    readonly reason?: string,
    readonly status?: number,
    readonly retryAfterSeconds?: number,
  ) {
    super("The account's smart account could not be deployed");
    this.name = 'AccountNotDeployedError';
  }

  // accounts refused the deploy for good: a 4xx but 429 (too many requests)
  // and a 409 with Retry-After (a deploy already running). A 409 without it is
  // final: the account can't be deployed on the chain (no kernel there, and
  // DIMO's key has left the root) or needs support (more than one account
  // matches). Trying again with the same session can't help, so the person is
  // sent to developer support instead.
  get refused(): boolean {
    const { status } = this;
    return (
      status !== undefined &&
      status >= 400 &&
      status < 500 &&
      status !== 429 &&
      !(status === 409 && this.retryAfterSeconds !== undefined)
    );
  }
}

// Whole minutes to wait, for the message; null when accounts didn't say.
export const minutesToWait = (error: TooManyCodeTriesError): number | null =>
  error.retryAfterSeconds && error.retryAfterSeconds > 0
    ? Math.ceil(error.retryAfterSeconds / 60)
    : null;

// An error's name, and accounts' code and HTTP status when it has them, and
// nothing else: what is reported or logged from a step that held an email
// code's proof (the session's private key), whose errors are never handed on
// whole.
export const errorName = (error: unknown): string => {
  if (!(error instanceof Error)) return typeof error;
  const { code, status } = error as { code?: unknown; status?: unknown };
  return [
    error.name,
    typeof code === 'string' ? code : undefined,
    typeof status === 'number' ? String(status) : undefined,
  ]
    .filter(Boolean)
    .join(' ');
};
