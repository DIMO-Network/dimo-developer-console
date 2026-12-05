'use client';

import { useTranslations } from 'next-intl';
import { FC, useEffect, useRef, useState } from 'react';
import { captureException } from '@sentry/nextjs';
import { Modal } from '@/components/Modal';
import { Title } from '@/components/Title';
import { Button } from '@/components/Button';
import { TextField } from '@/components/TextField';
import {
  emailCodeCredential,
  forgetProvenCode,
  passkeySignIn,
  renewConsoleSession,
  sendEmailCode,
  SignedInElsewhereError,
  type ConsoleAccount,
  type TurnkeyCredential,
} from '@/services/consoleSignIn';
import {
  AccountNeedsSupportError,
  errorName,
  NoAccountForEmailError,
  UnknownPasskeyError,
} from '@/services/emailCodeErrors';
import {
  isReportableCodeError,
  useEmailCodeErrorMessage,
} from '@/hooks/useEmailCodeErrorMessage';
import { passkeySignInConfigured } from '@/services/accountsSdk';
import { usePasskey } from '@/hooks/usePasskey';
import { isUnexpectedFailure, reportUnexpected } from '@/utils/upstreamErrors';

const RESEND_AFTER_SECONDS = 30;

// Message keys in the common namespace; the error state holds one and the
// dialog translates it.
export const PASSKEY_FAILED = 'sessionExpired.errors.passkeyFailed';
export const CODE_FAILED = 'sessionExpired.errors.codeFailed';
export const CODE_CHECK_FAILED = 'sessionExpired.errors.codeCheckFailed';
export const SEND_FAILED = 'sessionExpired.errors.sendFailed';
export const RENEW_FAILED = 'sessionExpired.errors.renewFailed';
export const START_AGAIN = 'sessionExpired.errors.startAgain';
export const SIGNED_IN_ELSEWHERE = 'sessionExpired.errors.signedInElsewhere';
export const OTHER_ACCOUNT = 'sessionExpired.errors.otherAccount';
export const CODE_OTHER_ACCOUNT = 'sessionExpired.errors.codeOtherAccount';

// A proven key with less left than this is not worth renewing with: the new
// session keeps the key's expiry.
const MIN_KEY_SECONDS_LEFT = 60;

interface Props {
  account: ConsoleAccount;
  onRenewed: () => void;
  // The shared session changed while renewing (another tab signed out, or in
  // as someone else): the provider checks it and follows.
  onStale: () => void;
  onSignOut: () => void;
}

const isUsable = (
  credential: TurnkeyCredential | null,
): credential is TurnkeyCredential =>
  !!credential && credential.expiry - Date.now() / 1000 > MIN_KEY_SECONDS_LEFT;

// Shown over the page when the session expires: sign in again as the same
// account, with the passkey or an emailed code, without leaving the page.
// Nothing is sent or prompted until the user asks: the session can expire
// while they are away, and a passkey prompt needs a click.
export const SessionExpiredDialog: FC<Props> = ({
  account,
  onRenewed,
  onStale,
  onSignOut,
}) => {
  const t = useTranslations('common');
  // What GET /v2/me said at the sign-in: no lookup by email.
  const { hasPasskey } = account;
  // Like the sign-in page: a passkey only where this browser can use one.
  const { isPasskeyAvailable } = usePasskey();
  const [otpId, setOtpId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  // Once the user signs out, nothing else may start: no code is emailed and
  // no passkey prompt opens for an account on its way out.
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Why a code couldn't be sent or checked, already translated, when accounts
  // said (too many tries, or codes unavailable). Shown in place of `error`.
  const [codeProblem, setCodeProblem] = useState<string | null>(null);
  // accounts won't sign this account in until developer support sorts it out
  // (AccountNeedsSupportError): the message stays, and only sign-out is left.
  const [needsSupport, setNeedsSupport] = useState(false);
  const codeErrorMessage = useEmailCodeErrorMessage();
  const [sentAt, setSentAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  // A key the user already proved (passkey or code) whose renewal failed
  // after it: trying again reuses it, without a second prompt or a spent code.
  const [proven, setProven] = useState<TurnkeyCredential | null>(null);
  // Stops a renewal in flight when the dialog closes or the user signs out,
  // so its cookie isn't set behind them.
  const closing = useRef<AbortController | null>(null);
  const closingController = () => (closing.current ??= new AbortController());
  useEffect(() => {
    // A fresh one per mount: React's development double mount aborts the first.
    const controller = new AbortController();
    closing.current = controller;
    return () => controller.abort();
  }, []);

  // The resend countdown, until it reaches zero.
  const waiting = !!otpId && now - sentAt < RESEND_AFTER_SECONDS * 1000;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [waiting]);

  const renew = async (credential: TurnkeyCredential) => {
    const { signal } = closingController();
    let renewed: boolean;
    try {
      renewed = await renewConsoleSession({ account, credential, signal });
    } catch (renewError) {
      if (signal.aborted) return;
      if (renewError instanceof SignedInElsewhereError) {
        // Trying again would meet the same cookie.
        setProven(null);
        setError(SIGNED_IN_ELSEWHERE);
        return;
      }
      captureException(renewError);
      setProven(credential);
      setError(RENEW_FAILED);
      return;
    }
    // Closed or signing out meanwhile: the provider that asked is gone or
    // leaving, and has nothing left to hear.
    if (signal.aborted) return;
    setProven(null);
    if (renewed) onRenewed();
    else onStale();
  };

  const run = async (step: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setCodeProblem(null);
    try {
      await step();
    } finally {
      setBusy(false);
    }
  };

  const signOut = () => {
    setSigningOut(true);
    closingController().abort();
    onSignOut();
  };

  // Back to the choices, for another passkey prompt or a new code.
  const startOver = () => {
    setProven(null);
    setOtpId(null);
    setCode('');
    setError(null);
    setCodeProblem(null);
  };

  const tryAgain = () =>
    run(async () => {
      if (isUsable(proven)) return renew(proven);
      // Too old to renew with: back to the start, without the spent code.
      setProven(null);
      setOtpId(null);
      setCode('');
      setError(START_AGAIN);
    });

  // The passkey prompt lists every DIMO passkey on the device: Turnkey finds
  // the chosen one's account (STAMP_LOGIN against the parent org), which must
  // be this one.
  const withPasskey = () =>
    run(async () => {
      let credential: TurnkeyCredential;
      try {
        const signedIn = await passkeySignIn();
        if (signedIn.account.subOrganizationId !== account.subOrganizationId) {
          setError(OTHER_ACCOUNT);
          return;
        }
        credential = signedIn.credential;
      } catch (passkeyError) {
        // NotAllowedError: the user closed the prompt or it timed out.
        // UnknownPasskeyError: not a DIMO account's passkey.
        const name = (passkeyError as Error)?.name;
        if (
          name !== 'NotAllowedError' &&
          !(passkeyError instanceof UnknownPasskeyError) &&
          isReportableCodeError(passkeyError)
        ) {
          captureException(passkeyError);
        }
        // Too many requests, an outage, or an account only developer support
        // can sign in, on the account lookup after the prompt.
        const problem = codeErrorMessage(passkeyError);
        if (problem) setCodeProblem(problem);
        else setError(PASSKEY_FAILED);
        if (passkeyError instanceof AccountNeedsSupportError) setNeedsSupport(true);
        return;
      }
      await renew(credential);
    });

  const sendCode = () =>
    run(async () => {
      try {
        setOtpId(await sendEmailCode(account.email));
        setCode('');
        setSentAt(Date.now());
        setNow(Date.now());
      } catch (sendError) {
        if (isReportableCodeError(sendError)) captureException(sendError);
        const problem = codeErrorMessage(sendError);
        if (problem) setCodeProblem(problem);
        else setError(SEND_FAILED);
      }
    });

  const withCode = () =>
    run(async () => {
      if (!otpId) return;
      let signedIn: Awaited<ReturnType<typeof emailCodeCredential>>;
      try {
        signedIn = await emailCodeCredential({
          email: account.email,
          otpId,
          otp: code,
        });
      } catch (codeError) {
        // A refusal is a wrong or used code, nothing to report. Anything else
        // (no answer, a 5xx) is not the code's fault: say so, and report it.
        // Too many tries, or codes unavailable: not the code's fault either.
        // No account for the email any more: say the code couldn't be checked.
        // Its proof (the session's private key) stays in memory for a sign-up
        // this dialog never makes: forget it.
        if (codeError instanceof NoAccountForEmailError) {
          await forgetProvenCode(account.email);
          reportUnexpected(new Error(`Session renewal: ${errorName(codeError)}`));
          setError(CODE_CHECK_FAILED);
          return;
        }
        const problem = codeErrorMessage(codeError);
        if (problem) {
          if (isReportableCodeError(codeError)) reportUnexpected(codeError);
          setCodeProblem(problem);
          if (codeError instanceof AccountNeedsSupportError) setNeedsSupport(true);
          return;
        }
        if (isUnexpectedFailure(codeError)) {
          reportUnexpected(codeError);
          setError(CODE_CHECK_FAILED);
          return;
        }
        signedIn = null;
      }
      if (!signedIn) {
        setError(CODE_FAILED);
        return;
      }
      // As with the passkey: the code went to this account's email, but the
      // session it opened must be this account's too.
      if (signedIn.subOrganizationId !== account.subOrganizationId) {
        setError(CODE_OTHER_ACCOUNT);
        return;
      }
      await renew(signedIn.credential);
    });

  const resendIn = Math.max(0, RESEND_AFTER_SECONDS - Math.floor((now - sentAt) / 1000));

  const choices = () => {
    if (needsSupport) return null;
    if (proven) {
      return (
        <>
          <Button loading={busy} disabled={signingOut} onClick={() => void tryAgain()}>
            {t('sessionExpired.tryAgain')}
          </Button>
          <Button variant="ghost" disabled={busy || signingOut} onClick={startOver}>
            {t('sessionExpired.startOver')}
          </Button>
        </>
      );
    }
    if (otpId) {
      return (
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void withCode();
          }}
        >
          <p className="text-muted">
            {t('sessionExpired.codeSent', { email: account.email })}
          </p>
          <label htmlFor="session-expired-code" className="text-body-sm text-fg">
            {t('sessionExpired.codeLabel')}
          </label>
          <TextField
            id="session-expired-code"
            value={code}
            onChange={(event) =>
              setCode(event.target.value.replace(/\D/g, '').slice(0, 6))
            }
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            disabled={signingOut}
          />
          <Button type="submit" loading={busy} disabled={code.length !== 6 || signingOut}>
            {t('sessionExpired.continue')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={busy || signingOut || resendIn > 0}
            onClick={() => void sendCode()}
          >
            {resendIn > 0
              ? t('sessionExpired.resendIn', { seconds: resendIn })
              : t('sessionExpired.resend')}
          </Button>
        </form>
      );
    }
    if (isPasskeyAvailable === null) return null;
    if (hasPasskey && isPasskeyAvailable && passkeySignInConfigured()) {
      return (
        <>
          <Button loading={busy} disabled={signingOut} onClick={() => void withPasskey()}>
            {t('sessionExpired.withPasskey')}
          </Button>
          <Button
            variant="ghost"
            disabled={busy || signingOut}
            onClick={() => void sendCode()}
          >
            {t('sessionExpired.emailInstead')}
          </Button>
        </>
      );
    }
    return (
      <Button loading={busy} disabled={signingOut} onClick={() => void sendCode()}>
        {t('sessionExpired.emailCode')}
      </Button>
    );
  };

  return (
    // An opaque backdrop: a dialog the page had open shows nothing behind it.
    <Modal
      isOpen
      setIsOpen={() => {}}
      showClose={false}
      overlayClassName="bg-background backdrop-blur-none"
    >
      <div className="flex flex-col gap-4">
        <Title component="h2" className="text-panel-title text-ink">
          {t('sessionExpired.title')}
        </Title>
        {!otpId && !proven && (
          <p className="text-muted">
            {t('sessionExpired.description', { email: account.email })}
          </p>
        )}
        {choices()}
        {(codeProblem || error) && (
          <p role="alert" className="text-body-sm text-negative">
            {codeProblem ?? t(error!)}
          </p>
        )}
        {/* Always available: a hung request must not trap the user here. */}
        <Button variant="ghost" loading={signingOut} onClick={signOut}>
          {t('sessionExpired.signOut')}
        </Button>
      </div>
    </Modal>
  );
};

export default SessionExpiredDialog;
