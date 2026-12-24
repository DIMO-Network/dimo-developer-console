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
  getConsoleUser: jest.fn(async () => ({
    exists: true,
    currentWallet: '0x00000000000000000000000000000000000000bb',
  })),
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
  codeSignIn: jest.fn(async () => ({
    credential: {
      credentialBundle: 'bundle-1',
      privateKey: 'key-1',
      sessionSeconds: 900,
      expiry: Math.floor(Date.now() / 1000) + 900,
      session: 'tk.session.jwt',
    },
    subOrganizationId: 'sub-1',
  })),
  hasProvenCode: jest.fn(() => false),
  forgetProvenCode: jest.fn(),
  signUpWithProvenCode: jest.fn(),
}));
// Passkey sessions (STAMP_LOGIN against the parent org) and GET /v2/me.
jest.mock('@/services/accountSession', () => ({
  passkeySession: jest.fn(async () => ({
    credentialBundle: 'bundle-1',
    privateKey: 'key-1',
    sessionSeconds: 1800,
    expiry: Math.floor(Date.now() / 1000) + 1800,
    session: 'tk.passkey.jwt',
  })),
  accountForSession: jest.fn(async () => ({
    email: 'a@b.co',
    subOrganizationId: 'sub-1',
    hasPasskey: true,
    deployed: true,
  })),
  // The passkey path's GET /v2/me (a 401 there is no account for the passkey).
  accountForPasskeySession: jest.fn(async () => ({
    email: 'a@b.co',
    subOrganizationId: 'sub-1',
    hasPasskey: true,
    deployed: true,
  })),
}));
// The one deploy step of every sign-in (POST /v2/me/deploy, bounded).
jest.mock('@/services/accountDeploy', () => ({ ensureDeployed: jest.fn() }));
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

import { endSession, getConsoleUser, saveToken } from '@/actions/user';
import { createNewUser, completeUserData } from '@/app/sign-up/actions';
import { passkeyClient } from '@/config/turnkey';
import { AuthContext, type SignInResult } from '@/context/AuthContext';
import { withAuth } from '@/hoc/AuthProvider';
import {
  accountForPasskeySession,
  accountForSession,
  passkeySession,
} from '@/services/accountSession';
import { ensureDeployed } from '@/services/accountDeploy';
import {
  AccountNeedsSupportError,
  AccountNotDeployedError,
  NoAccountForEmailError,
} from '@/services/emailCodeErrors';
import { codeSignIn, forgetProvenCode } from '@/services/emailCodeSession';
import { readSession, SESSION_KEY } from '@/utils/globalAccountSession';

const nowS = () => Math.floor(Date.now() / 1000);

let lastResult: SignInResult | null = null;
const signInWith = (method: 'otp' | 'passkey', email = 'a@b.co') => {
  const SignIn = () => {
    const { setEmail, completeOtpLogin, loginWithPasskey } = useContext(AuthContext);
    const [step, setStep] = useState<'start' | 'email set' | 'signed in' | 'done'>(
      'start',
    );
    useEffect(() => {
      if (step === 'start') {
        if (method === 'otp') setEmail(email);
        setStep('email set');
      } else if (step === 'email set') {
        const login =
          method === 'otp'
            ? completeOtpLogin({ otp: '123456', otpId: 'otp-1' })
            : loginWithPasskey();
        void login.then((result) => {
          lastResult = result;
          setStep(result.status === 'signed-in' ? 'signed in' : 'done');
        });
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
      hasPasskey: true,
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

  it('an existing email: code, then signed in, then getMe', async () => {
    render(<SignInPage />);
    expect(await screen.findByText('signed in')).toBeInTheDocument();
    expect(codeSignIn).toHaveBeenCalledWith({
      email: 'a@b.co',
      codeHandle: 'otp-1',
      code: '123456',
    });
    expect(accountForSession).toHaveBeenCalledWith('tk.session.jwt');
    // console-api, by email only, says whether to make the console account.
    expect(getConsoleUser).toHaveBeenCalledWith('a@b.co');
    // The cookie, and the code session's JWT for the server's check.
    expect(saveToken).toHaveBeenCalledWith('t', 900, 'tk.session.jwt');
    expect(readSession()).toMatchObject({ subOrganizationId: 'sub-1', hasPasskey: true });
    expect(readSession()).not.toHaveProperty('did');
    expect(lastResult).toEqual({
      status: 'signed-in',
      newWalletAddress: '0x00000000000000000000000000000000000000bb',
      newConsoleUser: false,
    });
  });

  describe('a right code for an email with no DIMO account', () => {
    beforeEach(() => {
      (codeSignIn as jest.Mock).mockRejectedValueOnce(new NoAccountForEmailError());
    });

    it('is a new person: sign-up comes next, and nothing is stored', async () => {
      (getConsoleUser as jest.Mock).mockResolvedValueOnce({
        exists: false,
        currentWallet: null,
      });
      render(<SignInPage />);
      expect(await screen.findByText('done')).toBeInTheDocument();
      expect(lastResult).toEqual({ status: 'no-account' });
      expect(saveToken).not.toHaveBeenCalled();
      expect(forgetProvenCode).not.toHaveBeenCalled();
    });

    // Ruling 3: a console account from before global accounts gets the
    // contact-support message, and no sign-up.
    it('with a console account, needs support, and its proven code is dropped', async () => {
      render(<SignInPage />);
      expect(await screen.findByText('done')).toBeInTheDocument();
      expect(lastResult).toEqual({ status: 'needs-support' });
      expect(forgetProvenCode).toHaveBeenCalledWith('a@b.co');
      expect(saveToken).not.toHaveBeenCalled();
      expect(createNewUser).not.toHaveBeenCalled();
    });
  });

  // DIMO auth must not rely on an undeployed kernel's signature.
  describe('an account whose smart account is not deployed', () => {
    beforeEach(() => {
      (accountForSession as jest.Mock).mockResolvedValueOnce({
        email: 'a@b.co',
        subOrganizationId: 'sub-1',
        hasPasskey: false,
        deployed: false,
      });
    });

    it('is deployed with the session before DIMO is asked', async () => {
      render(<SignInPage />);
      expect(await screen.findByText('signed in')).toBeInTheDocument();
      expect(ensureDeployed).toHaveBeenCalledTimes(1);
      expect(ensureDeployed).toHaveBeenCalledWith('tk.session.jwt', false);
      expect((ensureDeployed as jest.Mock).mock.invocationCallOrder[0]).toBeLessThan(
        (getConsoleUser as jest.Mock).mock.invocationCallOrder[0],
      );
    });

    it('stops when the deploy fails, and retryDeploy goes on with the same session', async () => {
      (ensureDeployed as jest.Mock).mockRejectedValueOnce(
        new AccountNotDeployedError('x'),
      );
      let retry: () => Promise<SignInResult> = async () => ({ status: 'wrong-code' });
      const Page = withAuth(() => {
        const { setEmail, completeOtpLogin, retryDeploy } = useContext(AuthContext);
        const [step, setStep] = useState('start');
        useEffect(() => {
          retry = retryDeploy;
          if (step !== 'start') return;
          setEmail('a@b.co');
          setStep('asked');
          completeOtpLogin({ otp: '123456', otpId: 'otp-1' }).catch((e) =>
            setStep(e instanceof AccountNotDeployedError ? 'not deployed' : 'failed'),
          );
        });
        return <p>{step}</p>;
      });
      render(<Page />);

      expect(await screen.findByText('not deployed')).toBeInTheDocument();
      expect(getConsoleUser).not.toHaveBeenCalled();
      expect(saveToken).not.toHaveBeenCalled();
      expect(readSession()).toBeNull();

      await act(async () => {
        lastResult = await retry();
      });

      expect(lastResult).toMatchObject({ status: 'signed-in' });
      expect(codeSignIn).toHaveBeenCalledTimes(1);
      expect(ensureDeployed).toHaveBeenCalledTimes(2);
      expect(saveToken).toHaveBeenCalledWith('t', 900, 'tk.session.jwt');
    });
  });

  // accounts' final 409 on the code: the page sends the person to developer
  // support. Not a wrong code, no console lookup, and nothing stored.
  it('passes on an account accounts cannot sign in without developer support', async () => {
    (codeSignIn as jest.Mock).mockRejectedValueOnce(new AccountNeedsSupportError());
    const Page = withAuth(() => {
      const { setEmail, completeOtpLogin } = useContext(AuthContext);
      const [step, setStep] = useState('start');
      useEffect(() => {
        if (step !== 'start') return;
        setEmail('a@b.co');
        setStep('asked');
        completeOtpLogin({ otp: '123456', otpId: 'otp-1' }).then(
          (result) => setStep(result.status),
          (e) =>
            setStep(e instanceof AccountNeedsSupportError ? 'needs support' : 'failed'),
        );
      });
      return <p>{step}</p>;
    });
    render(<Page />);

    expect(await screen.findByText('needs support')).toBeInTheDocument();
    expect(getConsoleUser).not.toHaveBeenCalled();
    expect(forgetProvenCode).not.toHaveBeenCalled();
    expect(saveToken).not.toHaveBeenCalled();
    expect(readSession()).toBeNull();
  });

  it('says a wrong code is wrong', async () => {
    (codeSignIn as jest.Mock).mockResolvedValueOnce(null);
    render(<SignInPage />);
    expect(await screen.findByText('done')).toBeInTheDocument();
    expect(lastResult).toEqual({ status: 'wrong-code' });
    expect(accountForSession).not.toHaveBeenCalled();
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

  it("passkey sign-in on a fresh device: no email, the account is GET /v2/me's", async () => {
    render(<PasskeySignInPage />);
    expect(await screen.findByText('signed in')).toBeInTheDocument();
    expect(passkeySession).toHaveBeenCalledTimes(1);
    expect(accountForPasskeySession).toHaveBeenCalledWith('tk.passkey.jwt');
    expect(getConsoleUser).toHaveBeenCalledWith('a@b.co');
    // Not the old STAMP_LOGIN against the sub-organization a lookup named.
    expect(passkeyClient.stampLogin).not.toHaveBeenCalled();
    expect(saveToken).toHaveBeenCalledWith('t', 1800, 'tk.passkey.jwt');
    expect(readSession()).toMatchObject({
      token: 'bundle-1',
      eKey: 'key-1',
      subOrganizationId: 'sub-1',
      hasPasskey: true,
    });
  });

  it('makes the console account for a passkey whose account has none, and says so', async () => {
    (getConsoleUser as jest.Mock).mockResolvedValueOnce({
      exists: false,
      currentWallet: null,
    });
    (createNewUser as jest.Mock).mockResolvedValueOnce({ ok: true, data: {} });
    render(<PasskeySignInPage />);
    expect(await screen.findByText('signed in')).toBeInTheDocument();
    expect(createNewUser).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'a@b.co' }),
      't',
      'tk.passkey.jwt',
    );
    expect(lastResult).toMatchObject({ status: 'signed-in', newConsoleUser: true });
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
