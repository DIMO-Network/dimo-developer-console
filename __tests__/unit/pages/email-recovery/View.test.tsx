import { fireEvent, render, screen, waitFor } from '@testing-library/react';

let params = new URLSearchParams();
const replace = jest.fn();
jest.mock('next/navigation', () => ({
  useSearchParams: () => params,
  useRouter: () => ({ replace, back: jest.fn() }),
}));
jest.mock('@/hooks/useErrorHandler', () => ({ useErrorHandler: jest.fn() }));
jest.mock('@/services/emailCodeSession', () => ({
  requestCode: jest.fn(),
  credentialForCode: jest.fn(),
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
import { credentialForCode, requestCode } from '@/services/emailCodeSession';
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
  beforeEach(() => {
    params = new URLSearchParams();
    (requestCode as jest.Mock).mockResolvedValue('handle-1');
    (credentialForCode as jest.Mock).mockResolvedValue(CREDENTIAL);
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
    expect(credentialForCode).toHaveBeenCalledWith({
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
    (credentialForCode as jest.Mock).mockResolvedValue(null);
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
    (credentialForCode as jest.Mock).mockRejectedValue(new Error('accounts is down'));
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
    render(<View />);
    await submitEmail();

    fireEvent.click(screen.getByRole('button', { name: 'Send a new code' }));
    await waitFor(() => expect(requestCode).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('We sent a new code.'),
    );
    submitCode();

    await waitFor(() =>
      expect(credentialForCode).toHaveBeenCalledWith(
        expect.objectContaining({ codeHandle: 'handle-2' }),
      ),
    );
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
