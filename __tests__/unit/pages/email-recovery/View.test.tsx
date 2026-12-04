import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

let params = new URLSearchParams();
const replace = jest.fn();
jest.mock('next/navigation', () => ({
  useSearchParams: () => params,
  useRouter: () => ({ replace, back: jest.fn() }),
}));
jest.mock('@/hooks/useErrorHandler', () => ({ useErrorHandler: jest.fn() }));
jest.mock('@/services/emailCodeSession', () => ({
  requestCode: jest.fn(),
  codeSignIn: jest.fn(),
}));
const mockGetNewUserPasskey = jest.fn();
jest.mock('@/hooks/usePasskey', () => ({
  usePasskey: () => ({ getNewUserPasskey: mockGetNewUserPasskey }),
}));
jest.mock('@/actions/user', () => ({
  getUserInformation: jest.fn(),
  saveRecoveredPasskey: jest.fn(),
}));
jest.mock('@/services/turnkey', () => ({ getTurnkeyClient: jest.fn() }));
jest.mock('@/components/BubbleLoader', () => ({ BubbleLoader: () => null }));
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }));

import { captureException } from '@sentry/nextjs';
import { toast } from 'sonner';
import { getUserInformation, saveRecoveredPasskey } from '@/actions/user';
import { View } from '@/app/email-recovery/components/View';
import { codeSignIn, requestCode } from '@/services/emailCodeSession';
import {
  EmailCodeUnavailableError,
  TooManyCodeTriesError,
} from '@/services/emailCodeErrors';
import { getTurnkeyClient } from '@/services/turnkey';

const EMAIL = 'dev+fleet@x.test';
const CREDENTIAL = {
  credentialBundle: 'bundle-1',
  privateKey: 'key-1',
  sessionSeconds: 900,
  expiry: Math.floor(Date.now() / 1000) + 900,
};
const ATTESTATION = {
  credentialId: 'cred-1',
  clientDataJson: 'client-data',
  attestationObject: 'attestation-object',
  transports: ['AUTHENTICATOR_TRANSPORT_INTERNAL'],
};
const signed = (type: string) => ({
  body: JSON.stringify({ type }),
  stamp: { stampHeaderName: 'X-Stamp', stampHeaderValue: type },
  url: 'https://api.turnkey.com/public/v1/submit/x',
});
const SIGNED_DELETE = signed('ACTIVITY_TYPE_DELETE_AUTHENTICATORS');
const SIGNED_CREATE = signed('ACTIVITY_TYPE_CREATE_AUTHENTICATORS_V2');

const client = {
  getWhoami: jest.fn(),
  getAuthenticators: jest.fn(),
  stampDeleteAuthenticators: jest.fn(),
  stampCreateAuthenticators: jest.fn(),
  stampRecoverUser: jest.fn(),
};

const submitEmail = async (email = EMAIL) => {
  fireEvent.change(screen.getByRole('email-input'), { target: { value: email } });
  fireEvent.click(screen.getByRole('continue-button'));
  await screen.findByText('Enter the code from your email');
};
const submitCode = (code = '123456') => {
  fireEvent.change(screen.getByLabelText('Code'), { target: { value: code } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
};

describe('passkey recovery', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });
  beforeEach(() => {
    params = new URLSearchParams();
    (requestCode as jest.Mock).mockResolvedValue('handle-1');
    (codeSignIn as jest.Mock).mockResolvedValue({ credential: CREDENTIAL, did: null });
    (getUserInformation as jest.Mock).mockResolvedValue({ subOrganizationId: 'sub-1' });
    (saveRecoveredPasskey as jest.Mock).mockResolvedValue(true);
    (getTurnkeyClient as jest.Mock).mockReturnValue(client);
    mockGetNewUserPasskey.mockResolvedValue({
      attestation: ATTESTATION,
      encodedChallenge: 'challenge-1',
    });
    client.getWhoami.mockResolvedValue({
      organizationId: 'sub-1',
      userId: 'user-1',
      username: EMAIL,
    });
    client.getAuthenticators.mockResolvedValue({
      authenticators: [{ authenticatorId: 'a-1' }, { authenticatorId: 'a-2' }],
    });
    client.stampDeleteAuthenticators.mockResolvedValue(SIGNED_DELETE);
    client.stampCreateAuthenticators.mockResolvedValue(SIGNED_CREATE);
  });

  it('emails a code to the address as typed, + and all', async () => {
    render(<View />);
    await submitEmail();
    expect(requestCode).toHaveBeenCalledWith(EMAIL);
    expect(screen.getByText(`We sent a 6-digit code to ${EMAIL}.`)).toBeInTheDocument();
  });

  it('opens a session with the code, then replaces the passkeys with a new one', async () => {
    render(<View />);
    await submitEmail();
    submitCode('123456');

    await waitFor(() => expect(saveRecoveredPasskey).toHaveBeenCalled());
    expect(codeSignIn).toHaveBeenCalledWith({
      email: EMAIL,
      codeHandle: 'handle-1',
      code: '123456',
    });
    // The session the code opened stamps every request.
    expect(getTurnkeyClient).toHaveBeenCalledWith({ authKey: 'bundle-1', eKey: 'key-1' });
    expect(getUserInformation).toHaveBeenCalledWith(EMAIL);
    expect(client.getWhoami).toHaveBeenCalledWith({ organizationId: 'sub-1' });
    expect(mockGetNewUserPasskey).toHaveBeenCalledWith(EMAIL);
    // The removal of the old passkeys, as before.
    expect(client.stampDeleteAuthenticators).toHaveBeenCalledWith({
      type: 'ACTIVITY_TYPE_DELETE_AUTHENTICATORS',
      timestampMs: expect.stringMatching(/^\d+$/),
      organizationId: 'sub-1',
      parameters: { userId: 'user-1', authenticatorIds: ['a-1', 'a-2'] },
    });
    // The new passkey, as CREATE_AUTHENTICATORS_V2 in place of RECOVER_USER.
    expect(client.stampCreateAuthenticators).toHaveBeenCalledWith({
      type: 'ACTIVITY_TYPE_CREATE_AUTHENTICATORS_V2',
      timestampMs: expect.stringMatching(/^\d+$/),
      organizationId: 'sub-1',
      parameters: {
        userId: 'user-1',
        authenticators: [
          {
            authenticatorName: 'DIMO PASSKEY',
            challenge: 'challenge-1',
            attestation: ATTESTATION,
          },
        ],
      },
    });
    expect(client.stampRecoverUser).not.toHaveBeenCalled();
    expect(saveRecoveredPasskey).toHaveBeenCalledWith({
      email: EMAIL,
      signedCreateAuthenticatorsRequest: SIGNED_CREATE,
      signedAuthenticatorRemoval: SIGNED_DELETE,
    });
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/sign-in'));
    expect(toast.success).toHaveBeenCalledWith('Passkey rewired successfully');
  });

  it('creates the passkey once', async () => {
    render(<View />);
    await submitEmail();
    submitCode();
    await waitFor(() => expect(saveRecoveredPasskey).toHaveBeenCalled());
    expect(mockGetNewUserPasskey).toHaveBeenCalledTimes(1);
  });

  it('says so when accounts refuses the code, and stays on it', async () => {
    (codeSignIn as jest.Mock).mockResolvedValue(null);
    render(<View />);
    await submitEmail();
    submitCode('000000');

    expect(
      await screen.findByText("That code didn't work. Check it and try again."),
    ).toBeInTheDocument();
    expect(getTurnkeyClient).not.toHaveBeenCalled();
    expect(captureException).not.toHaveBeenCalled();
  });

  it("says so, and reports it, when the code can't be checked", async () => {
    (codeSignIn as jest.Mock).mockRejectedValue(new Error('accounts is down'));
    render(<View />);
    await submitEmail();
    submitCode();

    expect(
      await screen.findByText("Couldn't check that code. Try again."),
    ).toBeInTheDocument();
    expect(captureException).toHaveBeenCalled();
    expect(getTurnkeyClient).not.toHaveBeenCalled();
  });

  it('sends a new code on request, and checks the code against that one', async () => {
    (requestCode as jest.Mock)
      .mockResolvedValueOnce('handle-1')
      .mockResolvedValueOnce('handle-2');
    jest.useFakeTimers();
    render(<View />);
    await submitEmail();
    act(() => {
      jest.advanceTimersByTime(30_000);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Send a new code' }));
    await waitFor(() => expect(requestCode).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('We sent a new code.'),
    );
    submitCode();

    await waitFor(() =>
      expect(codeSignIn).toHaveBeenCalledWith(
        expect.objectContaining({ codeHandle: 'handle-2' }),
      ),
    );
  });

  // accounts answers a second send within 30 s with a decoy and sends nothing.
  it('lets a new code be sent only 30 s after the last, and counts down', async () => {
    jest.useFakeTimers();
    render(<View />);
    await submitEmail();

    const resend = screen.getByRole('button', { name: 'Send a new code in 30s' });
    expect(resend).toBeDisabled();
    act(() => {
      jest.advanceTimersByTime(10_000);
    });
    expect(screen.getByRole('button', { name: 'Send a new code in 20s' })).toBeDisabled();
    act(() => {
      jest.advanceTimersByTime(20_000);
    });
    expect(screen.getByRole('button', { name: 'Send a new code' })).toBeEnabled();
    expect(requestCode).toHaveBeenCalledTimes(1);
  });

  it('says how long to wait after too many wrong codes', async () => {
    (codeSignIn as jest.Mock).mockRejectedValue(new TooManyCodeTriesError(900));
    render(<View />);
    await submitEmail();
    submitCode();

    expect(
      await screen.findByText('Too many tries. Try again in 15 min.'),
    ).toBeInTheDocument();
    expect(captureException).not.toHaveBeenCalled();
  });

  it("says when codes can't be checked right now", async () => {
    (codeSignIn as jest.Mock).mockRejectedValue(new EmailCodeUnavailableError(503));
    render(<View />);
    await submitEmail();
    submitCode();

    expect(
      await screen.findByText(
        "Email codes aren't available right now. Try again shortly.",
      ),
    ).toBeInTheDocument();
  });

  // accounts' v1 lookup answers "no account" for an account that moved to
  // accounts v2 (it has a DID). accounts takes its session-stamped recovery
  // (spec A7): it goes the same way, as the account its code signed in to.
  it('recovers an account that moved to accounts v2 the same way, without the v1 lookup', async () => {
    (codeSignIn as jest.Mock).mockResolvedValue({
      credential: CREDENTIAL,
      did: 'did:dimo:abc',
      account: {
        subOrganizationId: 'sub-moved',
        walletAddress: '0x00000000000000000000000000000000000000cc',
        did: 'did:dimo:abc',
        hasPasskey: true,
        credentialIds: ['cred-0'],
      },
    });
    client.getWhoami.mockResolvedValue({
      organizationId: 'sub-moved',
      userId: 'user-9',
      username: EMAIL,
    });
    render(<View />);
    await submitEmail();
    submitCode();

    await waitFor(() => expect(saveRecoveredPasskey).toHaveBeenCalled());
    expect(getUserInformation).not.toHaveBeenCalled();
    expect(getTurnkeyClient).toHaveBeenCalledWith({ authKey: 'bundle-1', eKey: 'key-1' });
    expect(client.getWhoami).toHaveBeenCalledWith({ organizationId: 'sub-moved' });
    expect(client.stampCreateAuthenticators).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'ACTIVITY_TYPE_CREATE_AUTHENTICATORS_V2',
        organizationId: 'sub-moved',
      }),
    );
    expect(saveRecoveredPasskey).toHaveBeenCalledWith({
      email: EMAIL,
      signedCreateAuthenticatorsRequest: SIGNED_CREATE,
      signedAuthenticatorRemoval: SIGNED_DELETE,
    });
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/sign-in'));
  });

  it('stops, before any passkey prompt, when accounts has no account for the email', async () => {
    (getUserInformation as jest.Mock).mockResolvedValue(null);
    render(<View />);
    await submitEmail();
    submitCode();

    expect(
      await screen.findByText("There's no DIMO account for this email to recover."),
    ).toBeInTheDocument();
    expect(mockGetNewUserPasskey).not.toHaveBeenCalled();
    expect(saveRecoveredPasskey).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  // accounts refuses an empty DELETE_AUTHENTICATORS.
  it('removes nothing from an account that had no passkeys', async () => {
    client.getAuthenticators.mockResolvedValue({ authenticators: [] });
    render(<View />);
    await submitEmail();
    submitCode();

    await waitFor(() => expect(saveRecoveredPasskey).toHaveBeenCalled());
    expect(client.stampDeleteAuthenticators).not.toHaveBeenCalled();
    expect(saveRecoveredPasskey).toHaveBeenCalledWith({
      email: EMAIL,
      signedCreateAuthenticatorsRequest: SIGNED_CREATE,
      signedAuthenticatorRemoval: null,
    });
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/sign-in'));
  });

  it('says so when the new passkey cannot be saved, and tries again on request', async () => {
    (saveRecoveredPasskey as jest.Mock)
      .mockRejectedValueOnce(new Error('refused'))
      .mockResolvedValueOnce(true);
    render(<View />);
    await submitEmail();
    submitCode();

    expect(
      await screen.findByText(
        "Couldn't save your new passkey. Your device may keep one that doesn't sign you in; you can delete it. Try again, or start over.",
      ),
    ).toBeInTheDocument();
    expect(captureException).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/sign-in'));
    expect(saveRecoveredPasskey).toHaveBeenCalledTimes(2);
    expect(mockGetNewUserPasskey).toHaveBeenCalledTimes(2);
  });

  it('offers to try again when the passkey prompt is closed, without reporting it', async () => {
    mockGetNewUserPasskey.mockRejectedValueOnce(
      Object.assign(new Error('closed'), { name: 'NotAllowedError' }),
    );
    render(<View />);
    await submitEmail();
    submitCode();

    expect(
      await screen.findByText(
        "Couldn't set up your new passkey. Try again, or start over.",
      ),
    ).toBeInTheDocument();
    expect(captureException).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(saveRecoveredPasskey).toHaveBeenCalled());
  });

  it('starts over from the email form on request', async () => {
    (saveRecoveredPasskey as jest.Mock).mockRejectedValue(new Error('refused'));
    render(<View />);
    await submitEmail();
    submitCode();
    await screen.findByRole('button', { name: 'Start over' });

    fireEvent.click(screen.getByRole('button', { name: 'Start over' }));

    expect(await screen.findByRole('email-input')).toBeInTheDocument();
  });

  it("asks to start over once the code's session has ended", async () => {
    (saveRecoveredPasskey as jest.Mock).mockRejectedValue(new Error('refused'));
    (codeSignIn as jest.Mock).mockResolvedValue({
      credential: { ...CREDENTIAL, expiry: Math.floor(Date.now() / 1000) + 60 },
      did: null,
    });
    render(<View />);
    await submitEmail();
    submitCode();
    await screen.findByRole('button', { name: 'Try again' });
    (getTurnkeyClient as jest.Mock).mockClear();

    const later = Date.now() + 61_000;
    jest.spyOn(Date, 'now').mockReturnValue(later);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(
      await screen.findByText('That took too long. Start over for a new code.'),
    ).toBeInTheDocument();
    expect(getTurnkeyClient).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('says so when the code cannot be sent, and stays on the form', async () => {
    (requestCode as jest.Mock).mockRejectedValue(new Error('down'));
    render(<View />);
    fireEvent.change(screen.getByRole('email-input'), { target: { value: EMAIL } });
    fireEvent.click(screen.getByRole('continue-button'));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Something went wrong while sending the email',
      ),
    );
    expect(screen.getByRole('email-input')).toBeInTheDocument();
  });

  // Recovery emails no longer carry a link: one sent before the change opens
  // the start of recovery, and nothing runs from it.
  it('opens an old recovery link at the email form', async () => {
    params = new URLSearchParams(`flow=rewire-passkey&token=bundle&email=${EMAIL}`);
    render(<View />);

    expect(screen.getByRole('email-input')).toBeInTheDocument();
    await waitFor(() => expect(getUserInformation).not.toHaveBeenCalled());
    expect(getTurnkeyClient).not.toHaveBeenCalled();
  });
});
