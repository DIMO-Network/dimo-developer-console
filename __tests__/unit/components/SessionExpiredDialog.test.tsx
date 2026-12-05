import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';

// The parent org passkey sign-in stamps against.
process.env.NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID = 'parent-org-1';

jest.mock('@/services/consoleSignIn', () => ({
  passkeySignIn: jest.fn(),
  sendEmailCode: jest.fn(),
  emailCodeCredential: jest.fn(),
  renewConsoleSession: jest.fn(),
  forgetProvenCode: jest.fn(async () => undefined),
  SignedInElsewhereError: class SignedInElsewhereError extends Error {},
}));
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }));
jest.mock('@/hooks/usePasskey', () => ({
  usePasskey: jest.fn(() => ({ isPasskeyAvailable: true })),
}));

import * as Sentry from '@sentry/nextjs';
import {
  emailCodeCredential,
  forgetProvenCode,
  passkeySignIn,
  renewConsoleSession,
  sendEmailCode,
  SignedInElsewhereError,
} from '@/services/consoleSignIn';
import { SessionExpiredDialog } from '@/components/SessionExpiredDialog';
import { usePasskey } from '@/hooks/usePasskey';
import {
  AccountNeedsSupportError,
  EmailCodeUnavailableError,
  NoAccountForEmailError,
  PasskeySignInRefusedError,
  TooManyCodeTriesError,
  UnknownPasskeyError,
} from '@/services/emailCodeErrors';

const ACCOUNT = {
  email: 'sam@harness.dev',
  subOrganizationId: 'sub-sam',
  hasPasskey: true,
};
const CREDENTIAL = {
  credentialBundle: 'bundle',
  privateKey: 'key',
  sessionSeconds: 1800,
  expiry: Math.floor(Date.now() / 1000) + 1800,
  session: 'tk.session.jwt',
};
// Whether the account has a passkey: what GET /v2/me said at sign-in, kept in
// the session (no lookup).
let accountHasPasskey = true;
const theAccount = () => ({ ...ACCOUNT, hasPasskey: accountHasPasskey });
// The passkey prompt picked a passkey; Turnkey found its account.
const passkeyGives = (
  credential: typeof CREDENTIAL,
  account: { email: string; subOrganizationId: string; hasPasskey: boolean } = ACCOUNT,
) => (passkeySignIn as jest.Mock).mockResolvedValue({ credential, account });
// The emailed code was right; accounts opened a session in this sub-org.
const codeGives = (
  credential: typeof CREDENTIAL,
  subOrganizationId: string = ACCOUNT.subOrganizationId,
) =>
  (emailCodeCredential as jest.Mock).mockResolvedValue({ credential, subOrganizationId });

const show = () => {
  const onRenewed = jest.fn();
  const onStale = jest.fn();
  const onSignOut = jest.fn();
  const view = render(
    <SessionExpiredDialog
      account={theAccount()}
      onRenewed={onRenewed}
      onStale={onStale}
      onSignOut={onSignOut}
    />,
  );
  return { onRenewed, onStale, onSignOut, view };
};
// How Global Accounts answers a code check: refused (4xx) or failed (5xx).
const otpAnswered = (status: number) =>
  new AxiosError('otp', 'ERR_BAD_REQUEST', undefined, undefined, {
    status,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: {},
  });
const hasPasskey = (value: boolean) => {
  accountHasPasskey = value;
};

describe('SessionExpiredDialog', () => {
  beforeEach(() => {
    accountHasPasskey = true;
    (renewConsoleSession as jest.Mock).mockResolvedValue(true);
    (sendEmailCode as jest.Mock).mockResolvedValue('otp-1');
  });
  afterEach(() => {
    jest.useRealTimers();
    (usePasskey as jest.Mock).mockReturnValue({ isPasskeyAvailable: true });
  });

  it('says the session expired and offers the passkey when the account has one', async () => {
    hasPasskey(true);
    show();
    expect(screen.getByText('Your session expired')).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Continue with passkey' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Email me a code instead' })).toBeEnabled();
  });

  it('says too many requests when the account lookup after the passkey is rate limited, reporting nothing', async () => {
    hasPasskey(true);
    (passkeySignIn as jest.Mock).mockRejectedValue(new TooManyCodeTriesError(120));
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with passkey' }));

    expect(
      await screen.findByText('Too many tries. Try again in 2 min.'),
    ).toBeInTheDocument();
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('says codes are unavailable when the lookup after the passkey meets an outage', async () => {
    hasPasskey(true);
    const outage = new EmailCodeUnavailableError(503);
    (passkeySignIn as jest.Mock).mockRejectedValue(outage);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with passkey' }));

    expect(
      await screen.findByText(
        "Email codes aren't available right now. Try again shortly.",
      ),
    ).toBeInTheDocument();
    expect(Sentry.captureException).toHaveBeenCalledWith(outage);
  });

  it('offers only the emailed code when the parent org is not configured, though the account has a passkey', async () => {
    hasPasskey(true);
    const configured = process.env.NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID;
    process.env.NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID = '';
    try {
      show();
      expect(
        await screen.findByRole('button', { name: 'Email me a code' }),
      ).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Continue with passkey' })).toBeNull();
    } finally {
      process.env.NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID = configured;
    }
  });

  it('renews the session with the passkey, for the same account', async () => {
    hasPasskey(true);
    passkeyGives(CREDENTIAL);
    const { onRenewed, onSignOut } = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with passkey' }));
    await waitFor(() => expect(onRenewed).toHaveBeenCalledTimes(1));
    // STAMP_LOGIN against the parent org: no sub-organization to name.
    expect(passkeySignIn).toHaveBeenCalledWith();
    expect(renewConsoleSession).toHaveBeenCalledWith({
      account: theAccount(),
      credential: CREDENTIAL,
      signal: expect.any(AbortSignal),
    });
    expect(onSignOut).not.toHaveBeenCalled();
  });

  it("says a cancelled passkey prompt didn't work, without reporting it", async () => {
    hasPasskey(true);
    (passkeySignIn as jest.Mock).mockRejectedValue(
      Object.assign(new Error('cancelled'), { name: 'NotAllowedError' }),
    );
    const { onRenewed } = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with passkey' }));
    expect(
      await screen.findByText(
        "Couldn't confirm your passkey. Try again, or use an email code.",
      ),
    ).toBeInTheDocument();
    expect(Sentry.captureException).not.toHaveBeenCalled();
    expect(onRenewed).not.toHaveBeenCalled();
  });

  it('offers only an email code when the account has no passkey', async () => {
    hasPasskey(false);
    show();
    expect(await screen.findByRole('button', { name: 'Email me a code' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Continue with passkey' })).toBeNull();
  });

  // The prompt lists every DIMO passkey on the device: one of another account
  // must not renew this one's session.
  it('refuses a passkey of another account, renewing nothing', async () => {
    hasPasskey(true);
    passkeyGives(CREDENTIAL, { ...ACCOUNT, subOrganizationId: 'sub-other' });
    const { onRenewed } = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with passkey' }));
    expect(
      await screen.findByText(
        'That passkey belongs to another account. Try again, or use an email code.',
      ),
    ).toBeInTheDocument();
    expect(renewConsoleSession).not.toHaveBeenCalled();
    expect(onRenewed).not.toHaveBeenCalled();
  });

  it("says a passkey that isn't a DIMO account's didn't work, without reporting it", async () => {
    hasPasskey(true);
    (passkeySignIn as jest.Mock).mockRejectedValue(new UnknownPasskeyError());
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with passkey' }));
    expect(
      await screen.findByText(
        "Couldn't confirm your passkey. Try again, or use an email code.",
      ),
    ).toBeInTheDocument();
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  // Not an unknown passkey (a clock-skewed stamp, a wrong parent org): the
  // same neutral words, and a report.
  it('says a passkey sign-in Turnkey refused did not work, and reports it', async () => {
    hasPasskey(true);
    const refused = new PasskeySignInRefusedError(400);
    (passkeySignIn as jest.Mock).mockRejectedValue(refused);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with passkey' }));
    expect(
      await screen.findByText(
        "Couldn't confirm your passkey. Try again, or use an email code.",
      ),
    ).toBeInTheDocument();
    expect(Sentry.captureException).toHaveBeenCalledWith(refused);
    expect(renewConsoleSession).not.toHaveBeenCalled();
  });

  // GET /v2/me answered a final 409 after the passkey: as on the code path,
  // the message stays and only sign-out is left.
  it('sends a passkey account that needs developer support there, leaving only sign-out', async () => {
    hasPasskey(true);
    const needsSupport = new AccountNeedsSupportError();
    (passkeySignIn as jest.Mock).mockRejectedValueOnce(needsSupport);
    const { onRenewed } = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with passkey' }));
    expect(
      await screen.findByText(
        "We couldn't sign in to the account for this email. Please contact developer support.",
      ),
    ).toBeInTheDocument();
    expect(Sentry.captureException).toHaveBeenCalledWith(needsSupport);
    expect(renewConsoleSession).not.toHaveBeenCalled();
    expect(onRenewed).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Continue with passkey' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Email me a code/ })).toBeNull();
    expect(screen.queryByLabelText('Code')).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled();
    expect(passkeySignIn).toHaveBeenCalledTimes(1);
  });

  it('says a code could not be checked when the email has no account any more', async () => {
    hasPasskey(false);
    (emailCodeCredential as jest.Mock).mockRejectedValue(new NoAccountForEmailError());
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Email me a code' }));
    fireEvent.change(await screen.findByLabelText('Code'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(
      await screen.findByText("Couldn't check that code. Try again."),
    ).toBeInTheDocument();
    expect(renewConsoleSession).not.toHaveBeenCalled();
  });

  // The code proved the email has no account, so emailCodeSession kept its
  // proof (the session's private key) for a sign-up this dialog never makes.
  it('forgets the proof a code with no account left in memory', async () => {
    hasPasskey(false);
    (emailCodeCredential as jest.Mock).mockRejectedValue(new NoAccountForEmailError());
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Email me a code' }));
    fireEvent.change(await screen.findByLabelText('Code'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByText("Couldn't check that code. Try again.");
    expect(forgetProvenCode).toHaveBeenCalledTimes(1);
    expect(forgetProvenCode).toHaveBeenCalledWith(ACCOUNT.email);
  });

  it('sends a code only when asked, then renews the session with it', async () => {
    hasPasskey(false);
    codeGives(CREDENTIAL);
    const { onRenewed } = show();
    const ask = await screen.findByRole('button', { name: 'Email me a code' });
    expect(sendEmailCode).not.toHaveBeenCalled();
    fireEvent.click(ask);
    expect(
      await screen.findByText(`We sent a 6-digit code to ${ACCOUNT.email}.`),
    ).toBeInTheDocument();
    expect(sendEmailCode).toHaveBeenCalledWith(ACCOUNT.email);
    const submit = screen.getByRole('button', { name: 'Continue' });
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '12 34 56' } });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    await waitFor(() => expect(onRenewed).toHaveBeenCalledTimes(1));
    expect(emailCodeCredential).toHaveBeenCalledWith({
      email: ACCOUNT.email,
      otpId: 'otp-1',
      otp: '123456',
    });
    expect(renewConsoleSession).toHaveBeenCalledWith({
      account: theAccount(),
      credential: CREDENTIAL,
      signal: expect.any(AbortSignal),
    });
  });

  // As with the passkey: the code is for this account's email, but the session
  // it opened must be this account's too.
  it('refuses a code that opened another account, renewing nothing', async () => {
    hasPasskey(false);
    codeGives(CREDENTIAL, 'sub-other');
    const { onRenewed } = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Email me a code' }));
    fireEvent.change(await screen.findByLabelText('Code'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(
      await screen.findByText(
        'That code signed in to another account. Sign out, then sign in again.',
      ),
    ).toBeInTheDocument();
    expect(renewConsoleSession).not.toHaveBeenCalled();
    expect(onRenewed).not.toHaveBeenCalled();
  });

  // accounts' final 409 on the code: developer support, reported, and not a
  // wrong code. The message stays, and only sign-out is left: no code form to
  // send again, and no other way in.
  it('sends an account accounts cannot sign in to developer support, leaving only sign-out', async () => {
    hasPasskey(true);
    const needsSupport = new AccountNeedsSupportError();
    (emailCodeCredential as jest.Mock).mockRejectedValueOnce(needsSupport);
    const { onRenewed } = show();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Email me a code instead' }),
    );
    fireEvent.change(await screen.findByLabelText('Code'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(
      await screen.findByText(
        "We couldn't sign in to the account for this email. Please contact developer support.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("That code didn't work. Check it and try again."),
    ).toBeNull();
    expect(Sentry.captureException).toHaveBeenCalledWith(needsSupport);
    expect(renewConsoleSession).not.toHaveBeenCalled();
    expect(onRenewed).not.toHaveBeenCalled();

    expect(screen.queryByLabelText('Code')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Send a new code/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Continue with passkey' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Email me a code/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled();
    expect(emailCodeCredential).toHaveBeenCalledTimes(1);
  });

  it('says when a code is wrong and stays open', async () => {
    hasPasskey(false);
    (emailCodeCredential as jest.Mock).mockRejectedValue(otpAnswered(400));
    const { onRenewed } = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Email me a code' }));
    fireEvent.change(await screen.findByLabelText('Code'), {
      target: { value: '000000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(
      await screen.findByText("That code didn't work. Check it and try again."),
    ).toBeInTheDocument();
    expect(Sentry.captureException).not.toHaveBeenCalled();
    expect(onRenewed).not.toHaveBeenCalled();
  });

  it.each([
    ['fails', () => otpAnswered(503)],
    ['gets no answer', () => new Error('Network Error')],
  ])(
    "doesn't blame the code when checking it %s, and reports it",
    async (_name, failure) => {
      hasPasskey(false);
      (emailCodeCredential as jest.Mock).mockRejectedValue(failure());
      const { onRenewed } = show();
      fireEvent.click(await screen.findByRole('button', { name: 'Email me a code' }));
      fireEvent.change(await screen.findByLabelText('Code'), {
        target: { value: '123456' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
      expect(
        await screen.findByText("Couldn't check that code. Try again."),
      ).toBeInTheDocument();
      expect(Sentry.captureException).toHaveBeenCalledTimes(1);
      expect(onRenewed).not.toHaveBeenCalled();
    },
  );

  const enterCode = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Email me a code' }));
    fireEvent.change(await screen.findByLabelText('Code'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  };

  it('says how long to wait after too many wrong codes, without reporting it', async () => {
    hasPasskey(false);
    (emailCodeCredential as jest.Mock).mockRejectedValue(new TooManyCodeTriesError(900));
    const { onRenewed } = show();
    await enterCode();

    expect(
      await screen.findByText('Too many tries. Try again in 15 min.'),
    ).toBeInTheDocument();
    expect(Sentry.captureException).not.toHaveBeenCalled();
    expect(onRenewed).not.toHaveBeenCalled();
  });

  it("says when codes can't be checked right now, and reports it", async () => {
    hasPasskey(false);
    (emailCodeCredential as jest.Mock).mockRejectedValue(
      new EmailCodeUnavailableError(503),
    );
    show();
    await enterCode();

    expect(
      await screen.findByText(
        "Email codes aren't available right now. Try again shortly.",
      ),
    ).toBeInTheDocument();
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });

  it('says how long to wait when accounts sends no code yet', async () => {
    hasPasskey(false);
    (sendEmailCode as jest.Mock).mockRejectedValue(new TooManyCodeTriesError(60));
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Email me a code' }));

    expect(
      await screen.findByText('Too many tries. Try again in 1 min.'),
    ).toBeInTheDocument();
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('lets the user ask for a new code after 30 seconds', async () => {
    jest.useFakeTimers();
    hasPasskey(false);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Email me a code' }));
    await screen.findByLabelText('Code');
    expect(screen.getByRole('button', { name: 'Send a new code in 30s' })).toBeDisabled();
    act(() => {
      jest.advanceTimersByTime(30_000);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send a new code' }));
    await waitFor(() => expect(sendEmailCode).toHaveBeenCalledTimes(2));
  });

  it('reports a renewal that fails after the passkey, and stays open', async () => {
    hasPasskey(true);
    passkeyGives(CREDENTIAL);
    (renewConsoleSession as jest.Mock).mockRejectedValue(new Error('dex down'));
    const { onRenewed } = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with passkey' }));
    expect(
      await screen.findByText("Couldn't sign you in again. Try again, or sign out."),
    ).toBeInTheDocument();
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    expect(onRenewed).not.toHaveBeenCalled();
  });

  it('tries the renewal again with the key already proven, without a second passkey prompt', async () => {
    hasPasskey(true);
    passkeyGives(CREDENTIAL);
    (renewConsoleSession as jest.Mock)
      .mockRejectedValueOnce(new Error('dex down'))
      .mockResolvedValueOnce(true);
    const { onRenewed } = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with passkey' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(onRenewed).toHaveBeenCalledTimes(1));
    expect(passkeySignIn).toHaveBeenCalledTimes(1);
    expect(renewConsoleSession).toHaveBeenCalledTimes(2);
  });

  it('tries the renewal again without reusing a spent email code', async () => {
    hasPasskey(false);
    codeGives(CREDENTIAL);
    (renewConsoleSession as jest.Mock)
      .mockRejectedValueOnce(new Error('dex down'))
      .mockResolvedValueOnce(true);
    const { onRenewed } = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Email me a code' }));
    fireEvent.change(await screen.findByLabelText('Code'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(onRenewed).toHaveBeenCalledTimes(1));
    expect(emailCodeCredential).toHaveBeenCalledTimes(1);
    expect(renewConsoleSession).toHaveBeenCalledTimes(2);
  });

  it('asks the provider to follow the shared session when it changed during the renewal', async () => {
    hasPasskey(true);
    passkeyGives(CREDENTIAL);
    (renewConsoleSession as jest.Mock).mockResolvedValue(false);
    const { onRenewed, onStale } = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with passkey' }));
    await waitFor(() => expect(onStale).toHaveBeenCalledTimes(1));
    expect(onRenewed).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says another account holds the session, instead of offering a retry that would meet it again', async () => {
    hasPasskey(true);
    passkeyGives(CREDENTIAL);
    (renewConsoleSession as jest.Mock).mockRejectedValue(new SignedInElsewhereError());
    const { onRenewed, onStale } = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with passkey' }));
    expect(
      await screen.findByText(
        'Another account is signed in on this browser. Sign out to switch accounts.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(Sentry.captureException).not.toHaveBeenCalled();
    expect(onRenewed).not.toHaveBeenCalled();
    expect(onStale).not.toHaveBeenCalled();
  });

  it('tells the provider nothing about a renewal that ends after the dialog closed', async () => {
    hasPasskey(true);
    passkeyGives(CREDENTIAL);
    let finish: (renewed: boolean) => void = () => {};
    (renewConsoleSession as jest.Mock).mockReturnValue(
      new Promise<boolean>((resolve) => {
        finish = resolve;
      }),
    );
    const { onRenewed, onStale, view } = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with passkey' }));
    await waitFor(() => expect(renewConsoleSession).toHaveBeenCalledTimes(1));
    view.unmount();
    await act(async () => finish(false));
    expect(onStale).not.toHaveBeenCalled();
    expect(onRenewed).not.toHaveBeenCalled();
  });

  it('starts over, rather than renew with a key about to expire', async () => {
    hasPasskey(true);
    passkeyGives({
      ...CREDENTIAL,
      expiry: Math.floor(Date.now() / 1000) + 30,
    });
    (renewConsoleSession as jest.Mock).mockRejectedValue(new Error('dex down'));
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with passkey' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByText('That took too long. Start again.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue with passkey' })).toBeEnabled();
    expect(renewConsoleSession).toHaveBeenCalledTimes(1);
  });

  it('stops a renewal in flight when the dialog closes', async () => {
    hasPasskey(true);
    passkeyGives(CREDENTIAL);
    (renewConsoleSession as jest.Mock).mockReturnValue(new Promise(() => {}));
    const { view } = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with passkey' }));
    await waitFor(() => expect(renewConsoleSession).toHaveBeenCalledTimes(1));
    const { signal } = (renewConsoleSession as jest.Mock).mock.calls[0][0];
    expect(signal.aborted).toBe(false);
    view.unmount();
    expect(signal.aborted).toBe(true);
  });

  it('keeps Sign out available while a request hangs', async () => {
    hasPasskey(true);
    (passkeySignIn as jest.Mock).mockReturnValue(new Promise(() => {}));
    const { onSignOut } = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with passkey' }));
    const signOut = screen.getByRole('button', { name: 'Sign out' });
    expect(signOut).toBeEnabled();
    fireEvent.click(signOut);
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });

  it('offers the email code first where this browser cannot use a passkey', async () => {
    hasPasskey(true);
    (usePasskey as jest.Mock).mockReturnValue({ isPasskeyAvailable: false });
    show();
    expect(await screen.findByRole('button', { name: 'Email me a code' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Continue with passkey' })).toBeNull();
  });

  it('stops a renewal in flight when the user signs out', async () => {
    hasPasskey(true);
    passkeyGives(CREDENTIAL);
    (renewConsoleSession as jest.Mock).mockReturnValue(new Promise(() => {}));
    const { onSignOut } = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with passkey' }));
    await waitFor(() => expect(renewConsoleSession).toHaveBeenCalledTimes(1));
    const { signal } = (renewConsoleSession as jest.Mock).mock.calls[0][0];
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(signal.aborted).toBe(true);
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });

  it('can start over after a failed renewal, for a new prompt or code', async () => {
    hasPasskey(true);
    passkeyGives(CREDENTIAL);
    (renewConsoleSession as jest.Mock).mockRejectedValue(new Error('signer refused'));
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with passkey' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Start over' }));
    expect(screen.getByRole('button', { name: 'Continue with passkey' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Email me a code instead' })).toBeEnabled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('starts nothing else once the user signs out', async () => {
    hasPasskey(true);
    show();
    await screen.findByRole('button', { name: 'Continue with passkey' });
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(screen.getByRole('button', { name: 'Continue with passkey' })).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Email me a code instead' }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Email me a code instead' }));
    expect(sendEmailCode).not.toHaveBeenCalled();
  });

  it('signs out when asked', async () => {
    hasPasskey(true);
    const { onSignOut } = show();
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });
});
