import { act, render, screen, waitFor } from '@testing-library/react';
import { useContext, useEffect, useState } from 'react';
import { installFakeBroadcastChannel } from '@/utils/__fixtures__/fakeBroadcastChannel';

const replace = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));
jest.mock('@/hooks/useMixPanel', () => ({
  useMixPanel: () => ({ trackEvent: jest.fn() }),
}));
jest.mock('@/actions/user', () => ({
  saveToken: jest.fn(async () => undefined),
  endSession: jest.fn(async () => true),
}));
jest.mock('@/config/turnkey', () => ({
  turnkeyClient: { logout: jest.fn(async () => undefined) },
  passkeyClient: {
    stampLogin: jest.fn(async () => ({ session: 'session-token' })),
  },
}));
jest.mock('@turnkey/crypto', () => ({
  generateP256KeyPair: jest.fn(() => ({
    privateKey: 'session-key-1',
    publicKey: 'pub-1',
    publicKeyUncompressed: 'pub-1-uncompressed',
  })),
  decryptCredentialBundle: jest.fn(),
}));
// The session key, kept as a bundle and the key it opens with.
jest.mock('@/services/sessionKeyBundle', () => ({
  sessionKeyBundle: jest.fn(() => ({
    credentialBundle: 'bundle-1',
    privateKey: 'key-1',
  })),
}));
jest.mock('@/services/emailCodeSession', () => ({
  requestCode: jest.fn(),
  credentialForCode: jest.fn(async () => ({
    credentialBundle: 'bundle-1',
    privateKey: 'key-1',
    sessionSeconds: 900,
    expiry: Math.floor(Date.now() / 1000) + 900,
  })),
}));
jest.mock('@/actions/dimoAuth', () => ({
  exchangeDimoToken: jest.fn(),
  getDimoChallenge: jest.fn(async () => ({ challenge: 'challenge', state: 'state' })),
  getDimoToken: jest.fn(async () => ({ access_token: 't' })),
}));
jest.mock('@/services/turnkey', () => ({
  getTurnkeyClient: jest.fn(() => ({})),
  getTurnkeyWalletAddress: jest.fn(
    async () => '0x00000000000000000000000000000000000000aa',
  ),
}));
jest.mock('@/services/zerodev', () => ({
  getKernelAccount: jest.fn(async () => ({
    address: '0x00000000000000000000000000000000000000bb',
    signMessage: jest.fn(async () => '0xsigned'),
  })),
}));
jest.mock('@/app/sign-up/actions', () => ({
  createNewUser: jest.fn(),
  completeUserData: jest.fn(),
}));
jest.mock('@/utils/middlewareUtils', () => ({ decodeJwtToken: jest.fn() }));
jest.mock('@/utils/hardNavigate', () => ({ hardNavigate: jest.fn() }));
jest.mock('@/hoc/QueryProvider', () => ({ queryClient: { clear: jest.fn() } }));

import { endSession } from '@/actions/user';
import { createNewUser, completeUserData } from '@/app/sign-up/actions';
import { passkeyClient } from '@/config/turnkey';
import { AuthContext } from '@/context/AuthContext';
import { withAuth } from '@/hoc/AuthProvider';
import { credentialForCode } from '@/services/emailCodeSession';
import { sessionKeyBundle } from '@/services/sessionKeyBundle';
import { readSession, SESSION_KEY } from '@/utils/globalAccountSession';

const KERNEL = '0x00000000000000000000000000000000000000bb';
const nowS = () => Math.floor(Date.now() / 1000);

const signInWith = (method: 'otp' | 'passkey') => {
  const SignIn = () => {
    const { setUser, completeOtpLogin, loginWithPasskey } = useContext(AuthContext);
    const [step, setStep] = useState<'start' | 'user set' | 'signed in'>('start');
    useEffect(() => {
      if (step === 'start') {
        setUser({ email: 'a@b.co', subOrganizationId: 'sub-1' });
        setStep('user set');
      } else if (step === 'user set') {
        const login =
          method === 'otp'
            ? completeOtpLogin({
                otp: '123456',
                otpId: 'otp-1',
                existOnDevConsole: true,
                currentWalletValue: KERNEL,
              })
            : loginWithPasskey({ existOnDevConsole: true, currentWalletValue: KERNEL });
        void login.then(({ success }) => success && setStep('signed in'));
      }
    }, [step]);
    return <p>{step}</p>;
  };
  return SignIn;
};
const SignInPage = withAuth(signInWith('otp'));
const PasskeySignInPage = withAuth(signInWith('passkey'));
const IdlePage = withAuth(() => <p>sign in</p>);

const store = (over = {}) =>
  localStorage.setItem(
    SESSION_KEY,
    JSON.stringify({
      email: 'a@b.co',
      role: 'owner',
      subOrganizationId: 'sub-1',
      token: 'bundle-0',
      eKey: 'key-0',
      expiry: nowS() + 600,
      ...over,
    }),
  );

describe('withAuth and the shared session', () => {
  let fake: ReturnType<typeof installFakeBroadcastChannel>;
  let other: ReturnType<ReturnType<typeof installFakeBroadcastChannel>['otherTab']>;

  // One channel per tab lives in the store module for the whole file.
  beforeAll(() => {
    fake = installFakeBroadcastChannel();
  });
  afterAll(() => fake.restore());
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    other = fake.otherTab();
  });
  afterEach(() => other.close());

  it('a sign-in stores one session for every tab, with its key, and tells them', async () => {
    render(<SignInPage />);
    expect(await screen.findByText('signed in')).toBeInTheDocument();
    const session = readSession();
    expect(session).toMatchObject({
      email: 'a@b.co',
      role: 'owner',
      subOrganizationId: 'sub-1',
      token: 'bundle-1',
      eKey: 'key-1',
    });
    expect(sessionStorage.getItem('globalAccount')).toBeNull();
    expect(localStorage.getItem('GlobalAccountEmbeddedKey')).toBeNull();
    await waitFor(() =>
      expect(other.received).toContainEqual({
        from: expect.any(String),
        event: { type: 'signed-in', subOrganizationId: 'sub-1', expiry: session!.expiry },
      }),
    );
    expect(createNewUser).not.toHaveBeenCalled();
    expect(completeUserData).not.toHaveBeenCalled();
  });

  it("signs in with the code through accounts' v2 code flow, for the code's handle", async () => {
    render(<SignInPage />);
    expect(await screen.findByText('signed in')).toBeInTheDocument();
    expect(credentialForCode).toHaveBeenCalledWith({
      email: 'a@b.co',
      codeHandle: 'otp-1',
      code: '123456',
    });
  });

  it('sends a visitor with a live shared session from the sign-in page to /app', async () => {
    store();
    render(<IdlePage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/app'));
    expect(endSession).not.toHaveBeenCalled();
  });

  // Tabs still open on the console offer to sign in again with it
  // (SessionExpiredDialog); a sign-in here replaces it.
  it('leaves an expired shared session alone on the sign-in page', async () => {
    store({ expiry: nowS() - 5 });
    render(<IdlePage />);
    await act(async () => {});
    expect(localStorage.getItem(SESSION_KEY)).not.toBeNull();
    expect(other.received).not.toContainEqual({
      from: expect.any(String),
      event: { type: 'signed-out' },
    });
    expect(endSession).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalledWith('/app');
  });

  // Turnkey reads expirationSeconds as a window, not a point in time.
  it('asks Turnkey for a passkey session key that lasts 30 minutes', async () => {
    render(<PasskeySignInPage />);
    expect(await screen.findByText('signed in')).toBeInTheDocument();
    expect(passkeyClient.stampLogin).toHaveBeenCalledWith({
      organizationId: 'sub-1',
      publicKey: 'pub-1',
      expirationSeconds: '1800',
      invalidateExisting: false,
    });
  });

  it("stores the passkey session as the console's own key that Turnkey was given", async () => {
    render(<PasskeySignInPage />);
    expect(await screen.findByText('signed in')).toBeInTheDocument();
    expect(sessionKeyBundle).toHaveBeenCalledWith('session-key-1');
    expect(readSession()).toMatchObject({ token: 'bundle-1', eKey: 'key-1' });
  });

  describe('a sign-in page with no session', () => {
    // The mount check has found nothing.
    const idle = async () => {
      const view = render(<IdlePage />);
      await act(async () => {});
      expect(replace).not.toHaveBeenCalled();
      return view;
    };

    it('follows a sign-in made in another tab to /app', async () => {
      await idle();
      store();
      other.post({
        from: 'tab-2',
        event: { type: 'signed-in', subOrganizationId: 'sub-1', expiry: nowS() + 600 },
      });
      await waitFor(() => expect(replace).toHaveBeenCalledWith('/app'));
      expect(endSession).not.toHaveBeenCalled();
    });

    it('goes to /app when the tab comes back to a live session', async () => {
      await idle();
      store();
      act(() => {
        window.dispatchEvent(new Event('focus'));
      });
      await waitFor(() => expect(replace).toHaveBeenCalledWith('/app'));
    });

    it('goes to /app when the tab becomes visible with a live session', async () => {
      await idle();
      store();
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await waitFor(() => expect(replace).toHaveBeenCalledWith('/app'));
    });

    it('stops following once it is gone', async () => {
      const { unmount } = await idle();
      unmount();
      store();
      other.post({
        from: 'tab-2',
        event: { type: 'signed-in', subOrganizationId: 'sub-1', expiry: nowS() + 600 },
      });
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
      // A listener left behind would have been called by now: the signed-in
      // event is delivered at once, the store already holds its session.
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });
      expect(replace).not.toHaveBeenCalled();
    });
  });

  // Sign-up writes the session, then asks for company details on the same
  // page: coming back to the tab must not skip them.
  it('a tab that signed in itself stays on its page when it comes back', async () => {
    render(<SignInPage />);
    expect(await screen.findByText('signed in')).toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await act(async () => {});
    expect(replace).not.toHaveBeenCalled();
  });
});
