import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

const replace = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));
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
import { OtpSignup } from '@/app/sign-up/components/WalletCreation/OtpSignup';
import {
  AccountNeedsSupportError,
  EmailCodeUnavailableError,
  TooManyCodeTriesError,
} from '@/services/emailCodeErrors';

const onCodeProven = jest.fn();
const handleSignupComplete = jest.fn();
const show = () =>
  render(
    <OtpSignup
      email="dev@x.test"
      onCodeProven={onCodeProven}
      handleSignupComplete={handleSignupComplete}
    />,
  );
const button = (text: string) => screen.getByText(text).closest('button')!;
const typeCode = (code = '123456') =>
  screen
    .getAllByRole('textbox')
    .forEach((input, i) => fireEvent.change(input, { target: { value: code[i] } }));

describe('OtpSignup', () => {
  beforeEach(() => {
    mockBeginOtpLogin.mockResolvedValue('handle-1');
    mockCompleteOtpLogin.mockResolvedValue({ status: 'no-account' });
  });
  afterEach(() => jest.useRealTimers());

  const verify = async () => {
    show();
    await waitFor(() => expect(mockBeginOtpLogin).toHaveBeenCalled());
    typeCode();
    fireEvent.click(button('Sign In'));
  };

  // The code proved an email with no account: the sign-up goes on with it.
  it('goes on with the sign-up once the code proves the email', async () => {
    await verify();
    await waitFor(() => expect(onCodeProven).toHaveBeenCalledTimes(1));
    expect(mockCompleteOtpLogin).toHaveBeenCalledWith({
      otp: '123456',
      otpId: 'handle-1',
    });
    expect(handleSignupComplete).not.toHaveBeenCalled();
  });

  it('finishes with the console account made for an email that had a DIMO account', async () => {
    mockCompleteOtpLogin.mockResolvedValue({
      status: 'signed-in',
      newWalletAddress: '0xbb',
      newConsoleUser: true,
    });
    await verify();
    await waitFor(() => expect(handleSignupComplete).toHaveBeenCalledWith('0xbb'));
    expect(onCodeProven).not.toHaveBeenCalled();
  });

  it('goes to the app for an email that had both accounts already', async () => {
    mockCompleteOtpLogin.mockResolvedValue({
      status: 'signed-in',
      newWalletAddress: '0xbb',
      newConsoleUser: false,
    });
    await verify();
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/app'));
  });

  it('tells a console account from before global accounts to contact support', async () => {
    mockCompleteOtpLogin.mockResolvedValue({ status: 'needs-support' });
    await verify();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'This account needs its wallet restored before you can sign in. Please contact developer support.',
      ),
    );
    expect(replace).toHaveBeenCalledWith('/sign-in');
    expect(onCodeProven).not.toHaveBeenCalled();
  });

  // accounts' final 409 on the code: developer support, and off the code form,
  // where sending the code again would only meet the same 409.
  it('sends an account accounts cannot sign in to developer support, off the code form', async () => {
    const needsSupport = new AccountNeedsSupportError();
    mockCompleteOtpLogin.mockRejectedValueOnce(needsSupport);
    await verify();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "We couldn't sign in to the account for this email. Please contact developer support.",
      ),
    );
    expect(replace).toHaveBeenCalledWith('/sign-in');
    expect(captureException).toHaveBeenCalledWith(needsSupport);
    expect(onCodeProven).not.toHaveBeenCalled();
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
