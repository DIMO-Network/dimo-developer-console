import { render, waitFor } from '@testing-library/react';

const replace = jest.fn();
let params = new URLSearchParams('email=dev%40x.test');
jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => params,
}));
const mockLogin = jest.fn();
const mockSetUser = jest.fn();
jest.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ setUser: mockSetUser, loginWithPasskey: mockLogin }),
}));
jest.mock('@/hooks/useMixPanel', () => ({
  useMixPanel: () => ({ trackEvent: jest.fn() }),
}));
jest.mock('@/hooks/usePasskey', () => ({
  usePasskey: () => ({
    isPasskeyAvailable: true,
    getNewUserPasskey: async () => ({ encodedChallenge: 'c', attestation: {} }),
  }),
}));
jest.mock('@/actions/user', () => ({
  createUserGlobalAccount: jest.fn(async () => ({ subOrganizationId: 'org-1' })),
}));
jest.mock('@/services/globalAccount', () => ({ getUserSubOrganization: jest.fn() }));
jest.mock('sonner', () => ({ toast: { error: jest.fn() } }));
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }));
jest.mock('@/app/sign-up/components/WalletCreation/PasskeySignup', () => ({
  PasskeySignup: () => <p>Creating your account</p>,
}));
jest.mock('@/app/sign-up/components/WalletCreation/OtpSignup', () => ({
  OtpSignup: ({ email }: { email: string }) => <p>{`code sign-in for ${email}`}</p>,
}));
jest.mock('@/app/sign-up/components/WalletCreation/NoPasskeyAccount', () => ({
  NoPasskeySignup: () => null,
}));
jest.mock('@/app/sign-up/components/WalletCreation/AccountFound', () => ({
  AccountFoundSignup: () => null,
}));
import { toast } from 'sonner';
import { createUserGlobalAccount } from '@/actions/user';
import { getUserSubOrganization } from '@/services/globalAccount';
import { WalletCreation } from '@/app/sign-up/components/WalletCreation/WalletCreation';

// accounts' v1 lookup answers "no account" for an account that moved to
// accounts v2 (it has a DID), so sign-in sends it here; accounts then refuses
// to create it again. It signs in with an emailed code, as login.dimo.org does.
describe('WalletCreation for an account that moved to accounts v2', () => {
  beforeEach(() => {
    params = new URLSearchParams('email=dev%40x.test');
    mockSetUser.mockClear();
    replace.mockClear();
    (toast.error as jest.Mock).mockClear();
  });

  it('signs it in with an emailed code when accounts refuses to create it', async () => {
    (createUserGlobalAccount as jest.Mock).mockResolvedValueOnce({ accountMoved: true });
    const { findByText } = render(<WalletCreation onNext={jest.fn()} />);

    expect(await findByText('code sign-in for dev@x.test')).toBeInTheDocument();
    // No sub-organization yet: the code's sign-in names it.
    expect(mockSetUser).toHaveBeenCalledWith({
      email: 'dev@x.test',
      subOrganizationId: '',
    });
    expect(mockLogin).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  // The sign-in page found a v1 account a moment ago; it moved since.
  it('signs in with a code an account the second lookup no longer finds', async () => {
    params = new URLSearchParams('email=dev%40x.test&hasGlobalAccount=true');
    (getUserSubOrganization as jest.Mock).mockResolvedValueOnce(null);
    const { findByText } = render(<WalletCreation onNext={jest.fn()} />);

    expect(await findByText('code sign-in for dev@x.test')).toBeInTheDocument();
    expect(mockSetUser).toHaveBeenCalledWith({
      email: 'dev@x.test',
      subOrganizationId: '',
    });
    expect(toast.error).not.toHaveBeenCalled();
  });
});

// Each of these left the user on a spinner with no way out.
describe('WalletCreation', () => {
  beforeEach(() => {
    params = new URLSearchParams('email=dev%40x.test');
  });

  it('sends a visit without an email back to sign-in', async () => {
    params = new URLSearchParams('');
    render(<WalletCreation onNext={jest.fn()} />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/sign-in'));
  });

  it('leaves the spinner when signing in with the new passkey is refused', async () => {
    mockLogin.mockResolvedValue({ success: false });
    render(<WalletCreation onNext={jest.fn()} />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/sign-in'));
    expect(toast.error).toHaveBeenCalled();
  });

  it('leaves the spinner when signing in with the new passkey throws', async () => {
    mockLogin.mockRejectedValue(new Error('NotAllowedError'));
    render(<WalletCreation onNext={jest.fn()} />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/sign-in'));
    expect(toast.error).toHaveBeenCalled();
  });
});
