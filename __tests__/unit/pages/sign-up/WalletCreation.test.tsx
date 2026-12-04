import { act, render, waitFor } from '@testing-library/react';

const replace = jest.fn();
let params = new URLSearchParams('email=dev%40x.test');
jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => params,
}));
const mockSetEmail = jest.fn();
const mockHasProvenCode = jest.fn();
const mockSignUp = jest.fn();
jest.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    setEmail: mockSetEmail,
    hasProvenCode: mockHasProvenCode,
    signUpWithProvenCode: mockSignUp,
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
        code: 'internal',
        status: 500,
      }),
    );
    render(<WalletCreation onNext={jest.fn()} />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/sign-in'));
    expect(toast.error).toHaveBeenCalled();
    expect(Sentry.captureException).not.toHaveBeenCalled();
    expect(Sentry.captureMessage).toHaveBeenCalledWith('Sign-up failed', {
      extra: { error: 'AccountsError internal 500' },
    });
  });
});
