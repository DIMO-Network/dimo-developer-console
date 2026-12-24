import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

const replace = jest.fn();
let params = new URLSearchParams('email=dev%40x.test');
jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => params,
}));
const mockSetEmail = jest.fn();
const mockHasProvenCode = jest.fn();
const mockSignUp = jest.fn();
const mockRetryDeploy = jest.fn();
jest.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    setEmail: mockSetEmail,
    hasProvenCode: mockHasProvenCode,
    signUpWithProvenCode: mockSignUp,
    retryDeploy: mockRetryDeploy,
  }),
}));
jest.mock('@/hooks/useMixPanel', () => ({
  useMixPanel: () => ({ trackEvent: jest.fn() }),
}));
const mockNewPasskey = jest.fn();
let mockPasskeyAvailable = true;
jest.mock('@/hooks/usePasskey', () => ({
  usePasskey: () => ({
    isPasskeyAvailable: mockPasskeyAvailable,
    getNewUserPasskey: mockNewPasskey,
  }),
}));
jest.mock('sonner', () => ({ toast: { error: jest.fn() } }));
jest.mock('@sentry/nextjs', () => ({
  captureException: jest.fn(),
  captureMessage: jest.fn(),
}));
jest.mock('@/app/sign-up/components/WalletCreation/PasskeySignup', () => ({
  PasskeySignup: () => <p>Creating your account with a passkey</p>,
}));
let proveCode: () => void = () => {};
jest.mock('@/app/sign-up/components/WalletCreation/OtpSignup', () => ({
  OtpSignup: ({ email, onCodeProven }: { email: string; onCodeProven: () => void }) => {
    proveCode = onCodeProven;
    return <p>{`code for ${email}`}</p>;
  },
}));
jest.mock('@/app/sign-up/components/WalletCreation/NoPasskeyAccount', () => ({
  NoPasskeySignup: () => <p>Creating your account without a passkey</p>,
}));
import * as Sentry from '@sentry/nextjs';
import { toast } from 'sonner';
import { WalletCreation } from '@/app/sign-up/components/WalletCreation/WalletCreation';
import {
  AccountNotDeployedError,
  EmailCodeUnavailableError,
  TooManyCodeTriesError,
} from '@/services/emailCodeErrors';

const attestation = {
  credentialId: 'cred-1',
  clientDataJson: 'client-data',
  attestationObject: 'attestation',
  transports: ['AUTHENTICATOR_TRANSPORT_INTERNAL'],
};

describe('WalletCreation on accounts v2', () => {
  beforeEach(() => {
    params = new URLSearchParams('email=dev%40x.test');
    mockPasskeyAvailable = true;
    mockHasProvenCode.mockResolvedValue(true);
    mockNewPasskey.mockResolvedValue({ encodedChallenge: 'challenge-1', attestation });
    mockSignUp.mockResolvedValue({
      status: 'signed-in',
      newWalletAddress: '0xbb',
      newConsoleUser: true,
    });
  });

  it('signs up with the code proven on the sign-in page and the new passkey', async () => {
    const onNext = jest.fn();
    render(<WalletCreation onNext={onNext} />);

    await waitFor(() =>
      expect(onNext).toHaveBeenCalledWith('wallet-creation', {
        email: 'dev@x.test',
        address: '0xbb',
      }),
    );
    expect(mockSetEmail).toHaveBeenCalledWith('dev@x.test');
    expect(mockSignUp).toHaveBeenCalledWith({
      passkey: { challenge: 'challenge-1', attestation },
    });
    expect(mockSignUp).toHaveBeenCalledTimes(1);
  });

  // As before: the passkey screen shows while the browser's prompt is open.
  it('shows the passkey screen while the passkey prompt is open', async () => {
    mockNewPasskey.mockReturnValue(new Promise(() => {}));
    const { findByText } = render(<WalletCreation onNext={jest.fn()} />);
    expect(await findByText('Creating your account with a passkey')).toBeInTheDocument();
    expect(mockSignUp).not.toHaveBeenCalled();
  });

  it('signs up without a passkey when the person closes the prompt', async () => {
    mockNewPasskey.mockRejectedValue(
      Object.assign(new Error('closed'), { name: 'NotAllowedError' }),
    );
    const onNext = jest.fn();
    const { findByText } = render(<WalletCreation onNext={onNext} />);

    expect(
      await findByText('Creating your account without a passkey'),
    ).toBeInTheDocument();
    await waitFor(() => expect(onNext).toHaveBeenCalled());
    expect(mockSignUp).toHaveBeenCalledWith({});
  });

  it('signs up without a passkey where the browser has none', async () => {
    mockPasskeyAvailable = false;
    render(<WalletCreation onNext={jest.fn()} />);
    await waitFor(() => expect(mockSignUp).toHaveBeenCalledWith({}));
    expect(mockNewPasskey).not.toHaveBeenCalled();
  });

  // Someone who came straight here: the code comes first, then the sign-up.
  it('asks for the emailed code first when none was proven', async () => {
    mockHasProvenCode.mockResolvedValue(false);
    const onNext = jest.fn();
    const { findByText } = render(<WalletCreation onNext={onNext} />);

    expect(await findByText('code for dev@x.test')).toBeInTheDocument();
    expect(mockSignUp).not.toHaveBeenCalled();

    await act(async () => proveCode());

    await waitFor(() => expect(onNext).toHaveBeenCalled());
    expect(mockSignUp).toHaveBeenCalledTimes(1);
  });

  it('sends a visit without an email back to sign-in', async () => {
    params = new URLSearchParams('');
    render(<WalletCreation onNext={jest.fn()} />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/sign-in'));
    expect(mockSignUp).not.toHaveBeenCalled();
  });

  // The screen is a spinner: a failure has to leave it, and is reported by
  // name only (this step held the code's proof).
  it('leaves the spinner when the sign-up fails, reporting it by name only', async () => {
    mockSignUp.mockRejectedValue(
      Object.assign(new Error('accounts said no'), {
        name: 'AccountsError',
        code: 'bad_request',
        status: 400,
      }),
    );
    render(<WalletCreation onNext={jest.fn()} />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/sign-in'));
    expect(toast.error).toHaveBeenCalled();
    expect(Sentry.captureException).not.toHaveBeenCalled();
    expect(Sentry.captureMessage).toHaveBeenCalledWith('Sign-up failed', {
      extra: { error: 'AccountsError bad_request 400' },
    });
  });

  // accounts didn't take the proof (429, 5xx): emailCodeSession keeps it, so
  // the same screen retries, with the passkey already made.
  it.each([
    [
      'too many requests',
      () => new TooManyCodeTriesError(900),
      'Too many tries. Try again in 15 min.',
    ],
    [
      'unavailable',
      () => new EmailCodeUnavailableError(503),
      "Email codes aren't available right now. Try again shortly.",
    ],
  ])(
    'stays on the screen with a retry when sign-up is %s, and the retry signs up again',
    async (_name, makeError, message) => {
      mockSignUp.mockRejectedValueOnce(makeError());
      const onNext = jest.fn();
      render(<WalletCreation onNext={onNext} />);

      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(replace).not.toHaveBeenCalled();
      expect(onNext).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

      await waitFor(() =>
        expect(onNext).toHaveBeenCalledWith('wallet-creation', {
          email: 'dev@x.test',
          address: '0xbb',
        }),
      );
      expect(mockSignUp).toHaveBeenCalledTimes(2);
      expect(mockSignUp).toHaveBeenLastCalledWith({
        passkey: { challenge: 'challenge-1', attestation },
      });
      expect(mockNewPasskey).toHaveBeenCalledTimes(1);
    },
  );

  it('offers the retry for a 5xx accounts answered with no explanation', async () => {
    mockSignUp.mockRejectedValueOnce(
      Object.assign(new Error('boom'), {
        name: 'AccountsError',
        code: 'internal',
        status: 500,
      }),
    );
    render(<WalletCreation onNext={jest.fn()} />);

    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  // DIMO auth must not rely on an undeployed kernel: when the deploy after
  // sign-up fails, nothing goes on until a retry deploys it.
  it('a deploy failure gives a retryable error with no further steps, and a retry goes on', async () => {
    mockSignUp.mockRejectedValueOnce(
      new AccountNotDeployedError('AccountsError internal 500'),
    );
    mockRetryDeploy.mockResolvedValueOnce({
      status: 'signed-in',
      newWalletAddress: '0xbb',
      newConsoleUser: true,
    });
    const onNext = jest.fn();
    render(<WalletCreation onNext={onNext} />);

    expect(await screen.findByText("Your wallet isn't ready yet")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Your DIMO account was created, but its wallet couldn't be set up. Try again in a moment.",
      ),
    ).toBeInTheDocument();
    expect(onNext).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(Sentry.captureMessage).toHaveBeenCalledWith('Account deploy failed', {
      extra: { error: 'AccountsError internal 500' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() =>
      expect(onNext).toHaveBeenCalledWith('wallet-creation', {
        email: 'dev@x.test',
        address: '0xbb',
      }),
    );
    // The retry is the deploy alone, with the same session: no second sign-up
    // and no second passkey prompt.
    expect(mockRetryDeploy).toHaveBeenCalledTimes(1);
    expect(mockSignUp).toHaveBeenCalledTimes(1);
    expect(mockNewPasskey).toHaveBeenCalledTimes(1);
  });

  it('a deploy accounts refused for good offers developer support, not Try again', async () => {
    mockSignUp.mockRejectedValueOnce(
      new AccountNotDeployedError('AccountsError forbidden 403', 403),
    );
    const onNext = jest.fn();
    render(<WalletCreation onNext={onNext} />);

    expect(await screen.findByText("Your wallet isn't ready yet")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Contact developer support' }),
    ).toHaveAttribute('href', 'mailto:developer-support@dimo.org');
    expect(onNext).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(mockRetryDeploy).not.toHaveBeenCalled();
  });

  it('stays on the retry when the deploy fails again', async () => {
    mockSignUp.mockRejectedValueOnce(new AccountNotDeployedError('a'));
    mockRetryDeploy.mockRejectedValueOnce(new AccountNotDeployedError('b'));
    const onNext = jest.fn();
    render(<WalletCreation onNext={onNext} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(mockRetryDeploy).toHaveBeenCalled());
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(onNext).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });
});
