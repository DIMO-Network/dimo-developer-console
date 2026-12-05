import { fireEvent, render, screen } from '@testing-library/react';

// The parent org passkey sign-in stamps against.
process.env.NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID = 'parent-org-1';

const push = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push, prefetch: jest.fn() }),
  useSearchParams: () => new URLSearchParams(''),
}));
const mockSetEmail = jest.fn();
jest.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ setEmail: mockSetEmail, completeExternalAuth: jest.fn() }),
}));
jest.mock('@/hooks/useErrorHandler', () => ({
  useErrorHandler: jest.fn(),
}));
jest.mock('@/hooks/useMixPanel', () => ({
  useMixPanel: () => ({ trackEvent: jest.fn() }),
}));
let mockPasskeyAvailable: boolean | null = true;
jest.mock('@/hooks/usePasskeyAvailability', () => ({
  usePasskeyAvailability: () => ({ isPasskeyAvailable: mockPasskeyAvailable }),
}));
// The v1 lookup this page used to ask before the code: must stay unasked.
jest.mock('@/actions/user', () => ({ getConsoleUser: jest.fn() }));
jest.mock('sonner', () => ({ toast: { error: jest.fn() } }));
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }));
jest.mock('@/app/sign-in/components', () => ({
  OtpInputForm: ({
    currentEmail,
    backToStart,
  }: {
    currentEmail: string;
    backToStart: () => void;
  }) => (
    <>
      <p>{`code sign-in for ${currentEmail}`}</p>
      <button onClick={backToStart}>Back</button>
    </>
  ),
  PasskeyLogin: ({ backToStart }: { backToStart: () => void }) => (
    <>
      <p>passkey sign-in</p>
      <button onClick={backToStart}>Back</button>
    </>
  ),
  SignInMethodForm: ({
    handleLogin,
    handlePasskeyLogin,
  }: {
    handleLogin: (email: string) => void;
    handlePasskeyLogin?: () => void;
  }) => (
    <>
      <button onClick={() => handleLogin('dev@x.test')}>Continue</button>
      {handlePasskeyLogin && <button onClick={handlePasskeyLogin}>With passkey</button>}
    </>
  ),
}));
import { getConsoleUser } from '@/actions/user';
import { View } from '@/app/sign-in/components/View/View';

describe('signing in', () => {
  beforeEach(() => {
    mockSetEmail.mockClear();
    push.mockClear();
    mockPasskeyAvailable = true;
  });

  // accounts v2 has no lookup by email: every email gets a code, and a new one
  // signs up after it (OtpInputForm).
  it('sends every email to the code screen, looking nothing up first', async () => {
    render(<View />);

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByText('code sign-in for dev@x.test')).toBeInTheDocument();
    expect(mockSetEmail).toHaveBeenCalledWith('dev@x.test');
    expect(getConsoleUser).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it('offers a passkey sign-in with no email, where the browser can use one', async () => {
    render(<View />);

    fireEvent.click(screen.getByRole('button', { name: 'With passkey' }));

    expect(await screen.findByText('passkey sign-in')).toBeInTheDocument();
    expect(mockSetEmail).not.toHaveBeenCalled();
  });

  it('offers no passkey sign-in when the parent org is not configured', () => {
    const configured = process.env.NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID;
    process.env.NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID = '';
    try {
      render(<View />);
      expect(screen.queryByRole('button', { name: 'With passkey' })).toBeNull();
    } finally {
      process.env.NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID = configured;
    }
  });

  it('offers no passkey where the browser has none', () => {
    mockPasskeyAvailable = false;
    render(<View />);
    expect(screen.queryByRole('button', { name: 'With passkey' })).toBeNull();
  });

  it.each([
    ['the code screen', 'Continue'],
    ['the passkey screen', 'With passkey'],
  ])('goes back to the email form from %s', async (_name, start) => {
    render(<View />);
    fireEvent.click(screen.getByRole('button', { name: start }));

    fireEvent.click(await screen.findByRole('button', { name: 'Back' }));

    expect(await screen.findByRole('button', { name: 'Continue' })).toBeInTheDocument();
  });
});
