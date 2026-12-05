import { render, waitFor } from '@testing-library/react';

const replace = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: jest.fn() }),
}));
const mockLoginWithPasskey = jest.fn();
jest.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ loginWithPasskey: mockLoginWithPasskey, retryDeploy: jest.fn() }),
}));
jest.mock('sonner', () => ({ toast: { error: jest.fn() } }));
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }));
jest.mock('@/components/BubbleLoader', () => ({ BubbleLoader: () => null }));

import { captureException } from '@sentry/nextjs';
import { toast } from 'sonner';
import { PasskeyLogin } from '@/app/sign-in/components/PasskeyLogin';
import {
  AccountNeedsSupportError,
  EmailCodeUnavailableError,
  NoAccountForPasskeyError,
  PasskeySignInRefusedError,
  TooManyCodeTriesError,
} from '@/services/emailCodeErrors';

describe('PasskeyLogin when Turnkey refuses the passkey sign-in', () => {
  beforeEach(() => jest.clearAllMocks());

  // Not an unknown passkey (a clock-skewed stamp, a wrong parent org): say it
  // failed, without blaming the passkey, and report it.
  it('says the sign-in failed and reports it', async () => {
    const refused = new PasskeySignInRefusedError(400);
    mockLoginWithPasskey.mockRejectedValue(refused);
    const backToStart = jest.fn();
    render(<PasskeyLogin backToStart={backToStart} />);

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Failed to login with passkey'),
    );
    expect(captureException).toHaveBeenCalledWith(refused);
    expect(backToStart).toHaveBeenCalled();
  });
});

describe('PasskeyLogin when accounts needs developer support for the account', () => {
  beforeEach(() => jest.clearAllMocks());

  // GET /v2/me answered a final 409 after the passkey: two accounts record its
  // sub-organization. Developer support, back at the start, and reported.
  it('says to contact developer support, goes back to the start, and reports it', async () => {
    const needsSupport = new AccountNeedsSupportError();
    mockLoginWithPasskey.mockRejectedValue(needsSupport);
    const backToStart = jest.fn();
    render(<PasskeyLogin backToStart={backToStart} />);

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "We couldn't sign in to the account for this email. Please contact developer support.",
      ),
    );
    expect(toast.error).not.toHaveBeenCalledWith('Failed to login with passkey');
    expect(captureException).toHaveBeenCalledWith(needsSupport);
    expect(backToStart).toHaveBeenCalled();
  });

  // GET /v2/me answered 401 to the session STAMP_LOGIN minted seconds ago: no
  // account for the passkey. The same support message, and still a report under
  // its own name, so a misconfiguration shows up.
  it('says to contact developer support for a passkey with no account, and reports it', async () => {
    const noAccount = new NoAccountForPasskeyError();
    mockLoginWithPasskey.mockRejectedValue(noAccount);
    const backToStart = jest.fn();
    render(<PasskeyLogin backToStart={backToStart} />);

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "We couldn't sign in to the account for this email. Please contact developer support.",
      ),
    );
    expect(captureException).toHaveBeenCalledWith(noAccount);
    expect((captureException as jest.Mock).mock.calls[0][0].name).toBe(
      'NoAccountForPasskeyError',
    );
    expect(backToStart).toHaveBeenCalled();
  });
});

describe('PasskeyLogin when the account lookup after the passkey fails', () => {
  beforeEach(() => jest.clearAllMocks());

  it('says how long to wait after too many requests, reporting nothing', async () => {
    mockLoginWithPasskey.mockRejectedValue(new TooManyCodeTriesError(900));
    const backToStart = jest.fn();
    render(<PasskeyLogin backToStart={backToStart} />);

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Too many tries. Try again in 15 min.'),
    );
    expect(captureException).not.toHaveBeenCalled();
    expect(backToStart).toHaveBeenCalled();
  });

  it('says codes are unavailable during an outage, and reports it', async () => {
    const outage = new EmailCodeUnavailableError(503);
    mockLoginWithPasskey.mockRejectedValue(outage);
    render(<PasskeyLogin backToStart={jest.fn()} />);

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Email codes aren't available right now. Try again shortly.",
      ),
    );
    expect(captureException).toHaveBeenCalledWith(outage);
  });
});
