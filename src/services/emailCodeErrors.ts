// Why an emailed code couldn't be sent or checked, when it isn't the code that
// was wrong (that answers null). Kept apart from emailCodeSession, which loads
// the SDK, so the code screens can tell them apart without loading it.

// accounts sends a second code to an email no sooner than this after the last
// (V2_EMAIL_CODE_MIN_INTERVAL_SECONDS): one asked for sooner is answered with a
// decoy and never sent, so the code in the inbox stops being the one checked.
export const CODE_RESEND_SECONDS = 30;

// 429: too many wrong codes for this email, or too many requests. Retry-After,
// when accounts gave one, says how long.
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

// Whole minutes to wait, for the message; null when accounts didn't say.
export const minutesToWait = (error: TooManyCodeTriesError): number | null =>
  error.retryAfterSeconds && error.retryAfterSeconds > 0
    ? Math.ceil(error.retryAfterSeconds / 60)
    : null;
