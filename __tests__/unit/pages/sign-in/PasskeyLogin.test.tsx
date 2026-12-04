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
  EmailCodeUnavailableError,
  TooManyCodeTriesError,
} from '@/services/emailCodeErrors';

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
