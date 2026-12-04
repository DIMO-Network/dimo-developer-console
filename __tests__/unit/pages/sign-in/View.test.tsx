import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const push = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push, prefetch: jest.fn() }),
  useSearchParams: () => new URLSearchParams(''),
}));
const mockSetUser = jest.fn();
jest.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ setUser: mockSetUser, completeExternalAuth: jest.fn() }),
}));
jest.mock('@/hooks/useErrorHandler', () => ({
  useErrorHandler: jest.fn(),
}));
jest.mock('@/hooks/useMixPanel', () => ({
  useMixPanel: () => ({ trackEvent: jest.fn() }),
}));
jest.mock('@/hooks/usePasskeyAvailability', () => ({
  usePasskeyAvailability: () => ({ isPasskeyAvailable: true }),
}));
jest.mock('@/actions/user', () => ({ getUserInformation: jest.fn() }));
jest.mock('sonner', () => ({ toast: { error: jest.fn() } }));
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }));
jest.mock('@/app/sign-in/components', () => ({
  OtpInputForm: ({ currentEmail }: { currentEmail: string }) => (
    <p>{`code sign-in for ${currentEmail}`}</p>
  ),
  PasskeyLogin: () => <p>passkey sign-in</p>,
  SignInMethodForm: ({ handleLogin }: { handleLogin: (email: string) => void }) => (
    <button onClick={() => handleLogin('dev@x.test')}>Continue</button>
  ),
}));
import { toast } from 'sonner';
import { getUserInformation } from '@/actions/user';
import { View } from '@/app/sign-in/components/View/View';

describe('signing in', () => {
  beforeEach(() => {
    mockSetUser.mockClear();
    push.mockClear();
    (toast.error as jest.Mock).mockClear();
  });

  // accounts' v1 lookup answers "no account" for an account that moved to
  // accounts v2 (it has a DID). It signs in with an emailed code, as
  // login.dimo.org does; the code's sign-in names its sub-organization. Sign-up
  // would create a global account and then fail on the email this console row
  // already holds.
  it('signs a console account the v1 lookup has no account for in with an emailed code', async () => {
    (getUserInformation as jest.Mock).mockResolvedValue({
      existsOnGlobalAccount: false,
      existsOnDevConsole: true,
      currentWalletAddress: '0x00000000000000000000000000000000000000bb',
      hasPasskey: false,
    });
    render(<View />);

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByText('code sign-in for dev@x.test')).toBeInTheDocument();
    expect(mockSetUser).toHaveBeenCalledWith({
      email: 'dev@x.test',
      subOrganizationId: '',
    });
    expect(push).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('signs a v1 account in as the account the lookup found, as before', async () => {
    (getUserInformation as jest.Mock).mockResolvedValue({
      existsOnGlobalAccount: true,
      existsOnDevConsole: true,
      currentWalletAddress: '0x00000000000000000000000000000000000000bb',
      hasPasskey: true,
      subOrganizationId: 'sub-1',
    });
    render(<View />);

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByText('passkey sign-in')).toBeInTheDocument();
    expect(mockSetUser).toHaveBeenCalledWith({
      email: 'dev@x.test',
      subOrganizationId: 'sub-1',
    });
  });

  it('still sends someone new to sign-up', async () => {
    (getUserInformation as jest.Mock).mockResolvedValue(null);
    render(<View />);

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitFor(() => expect(push).toHaveBeenCalledWith('/sign-up?email=dev%40x.test'));
  });
});
