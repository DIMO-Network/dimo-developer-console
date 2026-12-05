import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

const replace = jest.fn();
const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ replace, push }) }));
const mockBeginOtpLogin = jest.fn();
const mockCompleteOtpLogin = jest.fn();
jest.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    beginOtpLogin: mockBeginOtpLogin,
    completeOtpLogin: mockCompleteOtpLogin,
  }),
}));
jest.mock('@/components/BubbleLoader', () => ({ BubbleLoader: () => null }));
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }));

import { captureException } from '@sentry/nextjs';
import { toast } from 'sonner';
import { OtpInputForm } from '@/app/sign-in/components/OtpInputForm';
import {
  AccountNeedsSupportError,
  EmailCodeUnavailableError,
  TooManyCodeTriesError,
} from '@/services/emailCodeErrors';

const backToStart = jest.fn();
const show = () =>
  render(<OtpInputForm currentEmail="dev@x.test" backToStart={backToStart} />);
const button = (text: string) => screen.getByText(text).closest('button')!;
const typeCode = (code = '123456') =>
  screen
    .getAllByRole('textbox')
    .forEach((input, i) => fireEvent.change(input, { target: { value: code[i] } }));

describe('OtpInputForm', () => {
  beforeEach(() => {
    mockBeginOtpLogin.mockResolvedValue('handle-1');
    mockCompleteOtpLogin.mockResolvedValue({
      status: 'signed-in',
      newWalletAddress: '0xbb',
      newConsoleUser: false,
    });
  });
  afterEach(() => jest.useRealTimers());

  const verify = async () => {
    show();
    await waitFor(() => expect(mockBeginOtpLogin).toHaveBeenCalled());
    typeCode();
    fireEvent.click(button('Sign In'));
  };

  it('signs an existing account in and goes to the app', async () => {
    await verify();
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/app'));
    expect(mockCompleteOtpLogin).toHaveBeenCalledWith({
      otp: '123456',
      otpId: 'handle-1',
    });
  });

  it('goes on to onboarding when the console account was made just now', async () => {
    mockCompleteOtpLogin.mockResolvedValue({
      status: 'signed-in',
      newWalletAddress: '0xbb',
      newConsoleUser: true,
    });
    await verify();
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/sign-up?flow=build-for'));
  });

  // The proof stays in the browser's memory; the URL carries the email only.
  it('sends a new email on to sign up, with the email alone in the URL', async () => {
    mockCompleteOtpLogin.mockResolvedValue({ status: 'no-account' });
    await verify();
    await waitFor(() => expect(push).toHaveBeenCalledWith('/sign-up?email=dev%40x.test'));
    expect(replace).not.toHaveBeenCalled();
  });

  it('tells a console account from before global accounts to contact support', async () => {
    mockCompleteOtpLogin.mockResolvedValue({ status: 'needs-support' });
    await verify();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'This account needs its wallet restored before you can sign in. Please contact developer support.',
      ),
    );
    expect(backToStart).toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  // accounts' final 409 on the code: developer support too, and back to the
  // start, but reported, and never a wrong code.
  it('tells an account accounts cannot sign in to contact developer support, and reports it', async () => {
    const needsSupport = new AccountNeedsSupportError();
    mockCompleteOtpLogin.mockRejectedValueOnce(needsSupport);
    await verify();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "We couldn't sign in to the account for this email. Please contact developer support.",
      ),
    );
    expect(toast.error).not.toHaveBeenCalledWith('Invalid OTP code');
    expect(captureException).toHaveBeenCalledWith(needsSupport);
    expect(backToStart).toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it('says a wrong code is wrong', async () => {
    mockCompleteOtpLogin.mockResolvedValue({ status: 'wrong-code' });
    await verify();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Invalid OTP code'));
    expect(replace).not.toHaveBeenCalled();
  });

  it("says so when the first code can't be sent", async () => {
    mockBeginOtpLogin.mockRejectedValueOnce(new Error('down'));
    show();

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Couldn't send a code. Try again."),
    );
    expect(captureException).toHaveBeenCalled();
  });

  it('says how long to wait when accounts says too many', async () => {
    mockBeginOtpLogin.mockRejectedValueOnce(new TooManyCodeTriesError(120));
    show();

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Too many tries. Try again in 2 min.'),
    );
    expect(captureException).not.toHaveBeenCalled();
  });

  // accounts answers a second send within 30 s with a decoy and sends nothing.
  it('lets a new code be sent only 30 s after the last, and counts down', async () => {
    jest.useFakeTimers();
    show();
    await waitFor(() => expect(mockBeginOtpLogin).toHaveBeenCalledTimes(1));

    expect(await screen.findByText('Resend code in 30s')).toBeInTheDocument();
    expect(button('Resend code in 30s')).toBeDisabled();
    act(() => {
      jest.advanceTimersByTime(30_000);
    });
    expect(button('Resend Code')).toBeEnabled();

    mockBeginOtpLogin.mockResolvedValueOnce('handle-2');
    fireEvent.click(button('Resend Code'));
    expect(await screen.findByText('Resend code in 30s')).toBeInTheDocument();
    expect(mockBeginOtpLogin).toHaveBeenCalledTimes(2);

    typeCode();
    fireEvent.click(button('Sign In'));
    await waitFor(() =>
      expect(mockCompleteOtpLogin).toHaveBeenCalledWith(
        expect.objectContaining({ otpId: 'handle-2', otp: '123456' }),
      ),
    );
  });

  it('says how long to wait after too many wrong codes', async () => {
    mockCompleteOtpLogin.mockRejectedValueOnce(new TooManyCodeTriesError(900));
    show();
    await waitFor(() => expect(mockBeginOtpLogin).toHaveBeenCalled());
    typeCode();
    fireEvent.click(button('Sign In'));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Too many tries. Try again in 15 min.'),
    );
    expect(captureException).not.toHaveBeenCalled();
  });

  it("says when codes can't be checked right now", async () => {
    mockCompleteOtpLogin.mockRejectedValueOnce(new EmailCodeUnavailableError(503));
    show();
    await waitFor(() => expect(mockBeginOtpLogin).toHaveBeenCalled());
    typeCode();
    fireEvent.click(button('Sign In'));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Email codes aren't available right now. Try again shortly.",
      ),
    );
  });
});
