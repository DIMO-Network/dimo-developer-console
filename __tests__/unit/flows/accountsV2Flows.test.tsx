// The console's sign-in and sign-up against accounts v2, end to end in the
// browser: the real pages, AuthProvider, consoleSignIn, emailCodeSession and
// the SDK, over a fake network. Only what a browser can't do here is faked:
// Turnkey's enclave (loginWithEmail's sealing), the passkey prompt, the wallet
// stack and the server actions.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const ACCOUNTS = 'https://accounts.test';
const TURNKEY = 'https://api.turnkey.test';
const PARENT_ORG = 'parent-org-1';
const KERNEL = '0x00000000000000000000000000000000000000bb';

const mockPush = jest.fn();
const mockReplace = jest.fn();
let mockSearch = '';
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, prefetch: jest.fn() }),
  useSearchParams: () => new URLSearchParams(mockSearch),
}));
const mockTrackEvent = jest.fn();
jest.mock('@/hooks/useMixPanel', () => ({
  useMixPanel: () => ({ trackEvent: mockTrackEvent, identifyUser: jest.fn() }),
}));
jest.mock('@/hooks/usePasskeyAvailability', () => ({
  usePasskeyAvailability: () => ({ isPasskeyAvailable: true }),
}));
const mockNewPasskey = {
  encodedChallenge: 'challenge-1',
  attestation: {
    credentialId: 'cred-new',
    clientDataJson: 'client-data',
    attestationObject: 'attestation-object',
    transports: ['AUTHENTICATOR_TRANSPORT_INTERNAL'],
  },
};
jest.mock('@/hooks/usePasskey', () => ({
  usePasskey: () => ({
    isPasskeyAvailable: true,
    getNewUserPasskey: jest.fn(async () => mockNewPasskey),
  }),
}));
// The server actions: recorded, so the test can see everything that crosses.
jest.mock('@/actions/user', () => ({
  getConsoleUser: jest.fn(),
  saveToken: jest.fn(async () => undefined),
  getUser: jest.fn(async () => null),
  endSession: jest.fn(async () => true),
}));
jest.mock('@/actions/dimoAuth', () => ({
  exchangeDimoToken: jest.fn(),
  getDimoChallenge: jest.fn(async () => ({ challenge: 'challenge', state: 'state' })),
  getDimoToken: jest.fn(async () => ({ access_token: 'dimo-token' })),
}));
jest.mock('@/app/sign-up/actions', () => ({
  createNewUser: jest.fn(async () => ({ ok: true, data: {} })),
  completeUserData: jest.fn(async () => ({ ok: true, data: {} })),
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
jest.mock('@/config/turnkey', () => ({
  turnkeyConfig: { rpId: 'console.test' },
  turnkeyClient: { logout: jest.fn() },
  passkeyClient: { stampLogin: jest.fn() },
}));
// The browser's passkey prompt for STAMP_LOGIN.
jest.mock('@turnkey/sdk-browser', () => ({
  WebauthnStamper: jest.fn().mockImplementation(() => ({
    stamp: async () => ({
      stampHeaderName: 'X-Stamp-Webauthn',
      stampHeaderValue: 'passkey-stamp',
    }),
  })),
}));
// Turnkey's enclave seals the code in loginWithEmail; everything else in the
// SDK is real.
jest.mock('@dimo-network/transactions/accounts', () => ({
  ...jest.requireActual('@dimo-network/transactions/accounts'),
  loginWithEmail: jest.fn(),
}));
jest.mock('@sentry/nextjs', () => ({
  captureException: jest.fn(),
  captureMessage: jest.fn(),
}));
jest.mock('sonner', () => ({
  toast: { error: jest.fn(), success: jest.fn(), info: jest.fn() },
}));
jest.mock('@/hoc/QueryProvider', () => ({ queryClient: { clear: jest.fn() } }));
jest.mock('jose', () => ({ createRemoteJWKSet: jest.fn(), jwtVerify: jest.fn() }));

import * as Sentry from '@sentry/nextjs';
import { toast } from 'sonner';
import { loginWithEmail } from '@dimo-network/transactions/accounts';
import { generateP256KeyPair } from '@turnkey/crypto';
import { createNewUser, completeUserData } from '@/app/sign-up/actions';
import { getDimoChallenge, getDimoToken } from '@/actions/dimoAuth';
import { getConsoleUser, saveToken } from '@/actions/user';
import { withAuth } from '@/hoc/AuthProvider';
import { View as SignInView } from '@/app/sign-in/components/View/View';
import SignUpView from '@/app/sign-up/components/View/View';
import { hasProvenCode } from '@/services/emailCodeSession';
import { readSession } from '@/utils/globalAccountSession';
import {
  emailCodeProof,
  noAccountFor,
  secretsOf,
} from '@/utils/__fixtures__/emailCodeProof';

const SignInPage = withAuth(SignInView);
const SignUpPage = withAuth(SignUpView);

const nowS = () => Math.floor(Date.now() / 1000);
const b64url = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');
const jwtFor = (who: string) =>
  `${b64url({ alg: 'ES256' })}.${b64url({ exp: nowS() + 1800, user_id: who })}.sig`;
const answer = (status: number, body: unknown) => ({
  ok: status < 400,
  status,
  text: async () => JSON.stringify(body),
  json: async () => body,
  headers: { get: () => null },
});
const TARGET = '{"version":"v1.0.0","data":"enclave-signed-target"}';

// The account accounts knows, for GET /v2/me and sign-up's answer.
const accountView = (email: string, subOrganizationId: string) => ({
  did: null,
  email,
  emailVerified: true,
  subOrganizationId,
  walletAddress: '0x00000000000000000000000000000000000000aa',
  smartAccount: { address: KERNEL, chain: 'POLYGON' },
});
let accountsKnow: {
  email: string;
  subOrganizationId: string;
  hasPasskey: boolean;
  // false: GET /v2/me answers smartAccount null until a deploy.
  deployed?: boolean;
};
let signUpAnswer: () => ReturnType<typeof answer>;
let deployAnswer: () => ReturnType<typeof answer>;
const ACCOUNT_JWT = jwtFor('account');
const PASSKEY_JWT = jwtFor('passkey');

let codesSent = 0;
const network = jest.fn(async (input: unknown, init?: RequestInit) => {
  const url = String(input);
  if (url === `${ACCOUNTS}/api/v2/email-codes`) {
    codesSent += 1;
    return answer(202, { codeId: `code-${codesSent}`, encryptionTarget: TARGET });
  }
  if (url === `${ACCOUNTS}/api/v2/me` && init?.method === 'GET') {
    return answer(200, {
      ...accountView(accountsKnow.email, accountsKnow.subOrganizationId),
      ...(accountsKnow.deployed === false && { smartAccount: null }),
      hasPasskey: accountsKnow.hasPasskey,
      credentialIds: [],
      hasPhone: false,
    });
  }
  if (url === `${ACCOUNTS}/api/v2/accounts` && init?.method === 'POST') {
    return signUpAnswer();
  }
  if (url === `${ACCOUNTS}/api/v2/me/deploy` && init?.method === 'POST') {
    return deployAnswer();
  }
  if (url === `${TURNKEY}/public/v1/submit/stamp_login`) {
    return answer(200, {
      activity: { result: { stampLoginResult: { session: PASSKEY_JWT } } },
    });
  }
  throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`);
});
const requests = () =>
  network.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`);
const bodyOf = (path: string) => {
  const call = network.mock.calls.find(([url]) => String(url) === `${ACCOUNTS}${path}`);
  return JSON.parse(String(call![1]!.body));
};

const env = { ...process.env };
const realFetch = global.fetch;
beforeAll(() => {
  process.env.NEXT_PUBLIC_GA_API = ACCOUNTS;
  process.env.NEXT_PUBLIC_TURNKEY_API_BASE_URL = TURNKEY;
  process.env.NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID = PARENT_ORG;
  global.fetch = network as unknown as typeof fetch;
});
afterAll(() => {
  process.env = env;
  global.fetch = realFetch;
});
beforeEach(() => {
  localStorage.clear();
  mockSearch = '';
  signUpAnswer = () =>
    answer(201, {
      account: accountView(accountsKnow.email, accountsKnow.subOrganizationId),
      session: ACCOUNT_JWT,
    });
  deployAnswer = () =>
    answer(200, {
      ...accountView(accountsKnow.email, accountsKnow.subOrganizationId),
      hasPasskey: accountsKnow.hasPasskey,
      credentialIds: [],
      hasPhone: false,
    });
});
// Every request went to accounts v2 or Turnkey: none to a v1 accounts path.
afterEach(() => {
  for (const request of requests()) {
    expect(request).toMatch(
      new RegExp(`^(GET|POST|DELETE) (${ACCOUNTS}/api/v2/|${TURNKEY}/public/v1/)`),
    );
  }
});

const login = loginWithEmail as jest.Mock;
const loggedIn = (subOrganizationId: string) =>
  login.mockImplementationOnce(async () => {
    const key = generateP256KeyPair();
    return {
      subOrganizationId,
      walletAddress: '0x00000000000000000000000000000000000000aa',
      did: null,
      session: ACCOUNT_JWT,
      sessionKey: { privateKey: key.privateKey, publicKey: key.publicKey },
      emailVerified: true,
      otherCredentials: false,
    };
  });

const enterEmail = (email: string) => {
  fireEvent.change(screen.getByRole('email-input'), { target: { value: email } });
  fireEvent.click(screen.getByRole('continue-button'));
};
const enterCode = async (code = '123456') => {
  await waitFor(() =>
    expect(requests()).toContain(`POST ${ACCOUNTS}/api/v2/email-codes`),
  );
  const inputs = await screen.findAllByRole('textbox');
  inputs.forEach((input, i) => fireEvent.change(input, { target: { value: code[i] } }));
  fireEvent.click(screen.getByText('Sign In'));
};

describe('sign-in and sign-up on accounts v2', () => {
  it('an existing email: code, then signed in, then getMe', async () => {
    accountsKnow = {
      email: 'dev@x.test',
      subOrganizationId: 'sub-dev',
      hasPasskey: true,
    };
    (getConsoleUser as jest.Mock).mockResolvedValue({
      exists: true,
      currentWallet: KERNEL,
    });
    loggedIn('sub-dev');
    render(<SignInPage />);

    enterEmail('dev@x.test');
    await enterCode();

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/app'));
    expect(requests()).toEqual([
      `POST ${ACCOUNTS}/api/v2/email-codes`,
      `GET ${ACCOUNTS}/api/v2/me`,
    ]);
    expect(login).toHaveBeenCalledWith(
      expect.objectContaining({ accountsUrl: ACCOUNTS }),
      expect.objectContaining({
        email: 'dev@x.test',
        code: '123456',
        encryptionTarget: TARGET,
      }),
    );
    expect(getConsoleUser).toHaveBeenCalledWith('dev@x.test');
    expect(saveToken).toHaveBeenCalledWith('dimo-token', expect.any(Number), ACCOUNT_JWT);
    expect(createNewUser).not.toHaveBeenCalled();
    expect(readSession()).toMatchObject({
      email: 'dev@x.test',
      subOrganizationId: 'sub-dev',
      hasPasskey: true,
    });
  });

  it('a new email: code, then no_account, then sign-up, then signed in', async () => {
    accountsKnow = {
      email: 'new@x.test',
      subOrganizationId: 'sub-new',
      hasPasskey: true,
    };
    (getConsoleUser as jest.Mock).mockResolvedValue({
      exists: false,
      currentWallet: null,
    });
    const proof = emailCodeProof();
    login.mockRejectedValueOnce(noAccountFor(proof));
    const signIn = render(<SignInPage />);

    enterEmail('new@x.test');
    await enterCode();

    // To sign-up, with the email only: the proof stays in the browser's memory.
    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith('/sign-up?email=new%40x.test'),
    );
    expect(hasProvenCode('new@x.test')).toBe(true);
    signIn.unmount();

    mockSearch = 'email=new%40x.test';
    render(<SignUpPage />);

    expect(await screen.findByText('What are you building?')).toBeInTheDocument();
    // One code, then one sign-up with its proof and the new passkey; no second
    // code, and no deploy (accounts deploys in the sign-up).
    expect(requests()).toEqual([
      `POST ${ACCOUNTS}/api/v2/email-codes`,
      `POST ${ACCOUNTS}/api/v2/accounts`,
    ]);
    expect(bodyOf('/api/v2/accounts')).toMatchObject({
      email: 'new@x.test',
      proof: { verificationToken: proof.verificationToken },
      sessionPublicKey: proof.sessionKey.publicKey,
      passkey: {
        challenge: 'challenge-1',
        attestation: mockNewPasskey.attestation,
      },
      smartAccount: { chain: 'POLYGON' },
    });
    expect(createNewUser).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'new@x.test', address: KERNEL }),
      'dimo-token',
      ACCOUNT_JWT,
    );
    expect(saveToken).toHaveBeenCalledWith('dimo-token', expect.any(Number), ACCOUNT_JWT);
    expect(readSession()).toMatchObject({
      subOrganizationId: 'sub-new',
      hasPasskey: true,
    });
    expect(hasProvenCode('new@x.test')).toBe(false);
  });

  // DIMO auth must not rely on an undeployed kernel's signature.
  describe('a sign-up that came back without its smart account', () => {
    const signUpUndeployed = async (email: string, subOrganizationId: string) => {
      accountsKnow = { email, subOrganizationId, hasPasskey: true };
      signUpAnswer = () =>
        answer(201, {
          account: { ...accountView(email, subOrganizationId), smartAccount: null },
          session: ACCOUNT_JWT,
        });
      (getConsoleUser as jest.Mock).mockResolvedValue({
        exists: false,
        currentWallet: null,
      });
      login.mockRejectedValueOnce(noAccountFor(emailCodeProof()));
      const signIn = render(<SignInPage />);
      enterEmail(email);
      await enterCode();
      await waitFor(() => expect(mockPush).toHaveBeenCalled());
      signIn.unmount();
      mockSearch = `email=${encodeURIComponent(email)}`;
      render(<SignUpPage />);
    };

    it('deploys it, once, before going on', async () => {
      await signUpUndeployed('deploy1@x.test', 'sub-d1');

      expect(await screen.findByText('What are you building?')).toBeInTheDocument();
      expect(requests()).toEqual([
        `POST ${ACCOUNTS}/api/v2/email-codes`,
        `POST ${ACCOUNTS}/api/v2/accounts`,
        `POST ${ACCOUNTS}/api/v2/me/deploy`,
      ]);
      expect(bodyOf('/api/v2/me/deploy')).toEqual({ chain: 'POLYGON' });
      expect(createNewUser).toHaveBeenCalled();
    });

    it('stops with a retryable error when the deploy fails, signing nothing', async () => {
      deployAnswer = () => answer(500, { error: { code: 'internal', message: 'boom' } });
      await signUpUndeployed('deploy2@x.test', 'sub-d2');

      expect(await screen.findByText("Your wallet isn't ready yet")).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
      expect(getDimoChallenge).not.toHaveBeenCalled();
      expect(getDimoToken).not.toHaveBeenCalled();
      expect(createNewUser).not.toHaveBeenCalled();
      expect(saveToken).not.toHaveBeenCalled();
      expect(readSession()).toBeNull();
    });
  });

  // As the other apps (controller ruling): a sign-up 409 means the account
  // exists after all. The proof is forgotten and a fresh code signs in to it;
  // the same email proven with no account and refused again is for support.
  describe('a sign-up accounts answers 409', () => {
    const emailCodes = `POST ${ACCOUNTS}/api/v2/email-codes`;
    const signUps = `POST ${ACCOUNTS}/api/v2/accounts`;
    const realNow = Date.now.bind(Date);
    let later = 0;
    let clock: jest.SpyInstance;
    beforeEach(() => {
      later = 0;
      clock = jest.spyOn(Date, 'now').mockImplementation(() => realNow() + later);
      signUpAnswer = () => {
        // accounts sends the fresh code 30 s after the one the sign-up used.
        later += 31_000;
        return answer(409, {
          error: { code: 'conflict', message: 'account exists: sign in' },
        });
      };
      (getConsoleUser as jest.Mock).mockResolvedValue({
        exists: false,
        currentWallet: null,
      });
    });
    afterEach(() => clock.mockRestore());

    const reachSignUp = async (email: string) => {
      login.mockRejectedValueOnce(noAccountFor(emailCodeProof()));
      const signIn = render(<SignInPage />);
      enterEmail(email);
      await enterCode();
      await waitFor(() => expect(mockPush).toHaveBeenCalled());
      signIn.unmount();
      mockSearch = `email=${encodeURIComponent(email)}`;
      render(<SignUpPage />);
    };
    // The sign-up page's code screen, once its fresh code went out.
    const enterFreshCode = async () => {
      await waitFor(() =>
        expect(requests().filter((r) => r === emailCodes)).toHaveLength(2),
      );
      await screen.findByText(/Resend code in/);
      const inputs = await screen.findAllByRole('textbox');
      inputs.forEach((input, i) =>
        fireEvent.change(input, { target: { value: '654321'[i] } }),
      );
      fireEvent.click(screen.getByText('Sign In'));
    };

    it('forgets the proof and asks for a fresh code, which signs in to the account that now exists', async () => {
      accountsKnow = {
        email: 'race1@x.test',
        subOrganizationId: 'sub-r1',
        hasPasskey: true,
      };
      await reachSignUp('race1@x.test');

      await waitFor(() => expect(requests()).toContain(signUps));
      expect(hasProvenCode('race1@x.test')).toBe(false);
      await waitFor(() =>
        expect(toast.info).toHaveBeenCalledWith(
          'This email already has a DIMO account. Enter the new code we sent to sign in.',
        ),
      );
      loggedIn('sub-r1');
      await enterFreshCode();

      expect(await screen.findByText('What are you building?')).toBeInTheDocument();
      expect(requests()).toEqual([
        emailCodes,
        signUps,
        emailCodes,
        `GET ${ACCOUNTS}/api/v2/me`,
      ]);
      expect(login).toHaveBeenCalledTimes(2);
      expect(createNewUser).toHaveBeenCalledWith(
        expect.objectContaining({ email: 'race1@x.test', address: KERNEL }),
        'dimo-token',
        ACCOUNT_JWT,
      );
      expect(saveToken).toHaveBeenCalledWith(
        'dimo-token',
        expect.any(Number),
        ACCOUNT_JWT,
      );
      expect(readSession()).toMatchObject({ subOrganizationId: 'sub-r1' });
    });

    it('sends the same email, proven with no account and refused again, to developer support', async () => {
      accountsKnow = {
        email: 'race2@x.test',
        subOrganizationId: 'sub-r2',
        hasPasskey: true,
      };
      await reachSignUp('race2@x.test');
      await waitFor(() => expect(requests()).toContain(signUps));

      login.mockRejectedValueOnce(noAccountFor(emailCodeProof()));
      await enterFreshCode();

      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          "We couldn't create or sign in to an account for this email. Please contact developer support.",
        ),
      );
      expect(mockReplace).toHaveBeenCalledWith('/sign-in');
      expect(requests()).toEqual([emailCodes, signUps, emailCodes, signUps]);
      expect(hasProvenCode('race2@x.test')).toBe(false);
      expect(getDimoChallenge).not.toHaveBeenCalled();
      expect(createNewUser).not.toHaveBeenCalled();
      expect(saveToken).not.toHaveBeenCalled();
      expect(readSession()).toBeNull();
    });
  });

  // DIMO auth must not rely on an undeployed kernel's signature: every sign-in
  // deploys an account GET /v2/me says isn't, before DIMO's challenge.
  describe('a sign-in of an account that is not deployed', () => {
    const deployRequest = `POST ${ACCOUNTS}/api/v2/me/deploy`;
    const deployedBeforeChallenge = () => {
      const deploy = network.mock.calls.findIndex(
        ([url]) => String(url) === `${ACCOUNTS}/api/v2/me/deploy`,
      );
      expect(network.mock.invocationCallOrder[deploy]).toBeLessThan(
        (getDimoChallenge as jest.Mock).mock.invocationCallOrder[0],
      );
    };

    it('a code sign-in whose /me has a null smartAccount triggers one deploy, then continues', async () => {
      accountsKnow = {
        email: 'undeployed1@x.test',
        subOrganizationId: 'sub-u1',
        hasPasskey: false,
        deployed: false,
      };
      (getConsoleUser as jest.Mock).mockResolvedValue({
        exists: true,
        currentWallet: KERNEL,
      });
      loggedIn('sub-u1');
      render(<SignInPage />);

      enterEmail('undeployed1@x.test');
      await enterCode();

      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/app'));
      expect(requests()).toEqual([
        `POST ${ACCOUNTS}/api/v2/email-codes`,
        `GET ${ACCOUNTS}/api/v2/me`,
        deployRequest,
      ]);
      expect(bodyOf('/api/v2/me/deploy')).toEqual({ chain: 'POLYGON' });
      deployedBeforeChallenge();
      expect(saveToken).toHaveBeenCalledWith(
        'dimo-token',
        expect.any(Number),
        ACCOUNT_JWT,
      );
    });

    it('a passkey sign-in of an account that is not deployed deploys it once, then continues', async () => {
      accountsKnow = {
        email: 'undeployed2@x.test',
        subOrganizationId: 'sub-u2',
        hasPasskey: true,
        deployed: false,
      };
      (getConsoleUser as jest.Mock).mockResolvedValue({
        exists: true,
        currentWallet: KERNEL,
      });
      render(<SignInPage />);

      fireEvent.click(screen.getByRole('button', { name: 'Continue with passkey' }));

      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/app'));
      expect(requests()).toEqual([
        `POST ${TURNKEY}/public/v1/submit/stamp_login`,
        `GET ${ACCOUNTS}/api/v2/me`,
        deployRequest,
      ]);
      deployedBeforeChallenge();
    });

    it('a deployed account triggers no deploy call', async () => {
      accountsKnow = {
        email: 'deployed@x.test',
        subOrganizationId: 'sub-dp',
        hasPasskey: true,
      };
      (getConsoleUser as jest.Mock).mockResolvedValue({
        exists: true,
        currentWallet: KERNEL,
      });
      loggedIn('sub-dp');
      const view = render(<SignInPage />);
      enterEmail('deployed@x.test');
      await enterCode();
      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/app'));
      view.unmount();
      // A fresh browser for the passkey sign-in: no stored session to follow.
      localStorage.clear();
      mockReplace.mockClear();

      render(<SignInPage />);
      fireEvent.click(screen.getByRole('button', { name: 'Continue with passkey' }));
      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/app'));
      expect(requests()).toContain(`POST ${TURNKEY}/public/v1/submit/stamp_login`);

      expect(requests()).not.toContain(deployRequest);
    });

    it('a failed deploy stops with the retryable error, and Try again deploys and goes on', async () => {
      accountsKnow = {
        email: 'undeployed3@x.test',
        subOrganizationId: 'sub-u3',
        hasPasskey: false,
        deployed: false,
      };
      (getConsoleUser as jest.Mock).mockResolvedValue({
        exists: true,
        currentWallet: KERNEL,
      });
      deployAnswer = () => answer(500, { error: { code: 'internal', message: 'boom' } });
      loggedIn('sub-u3');
      render(<SignInPage />);

      enterEmail('undeployed3@x.test');
      await enterCode();

      expect(await screen.findByText("Your wallet isn't ready yet")).toBeInTheDocument();
      expect(getDimoChallenge).not.toHaveBeenCalled();
      expect(saveToken).not.toHaveBeenCalled();
      expect(readSession()).toBeNull();

      deployAnswer = () =>
        answer(200, {
          ...accountView(accountsKnow.email, accountsKnow.subOrganizationId),
          hasPasskey: false,
          credentialIds: [],
          hasPhone: false,
        });
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/app'));
      // The same session: no second code.
      expect(login).toHaveBeenCalledTimes(1);
      expect(requests().filter((r) => r === deployRequest)).toHaveLength(2);
      expect(readSession()).toMatchObject({ subOrganizationId: 'sub-u3' });
    });

    // A refusal (a 4xx but 409 or 429) won't change with the same session:
    // the person is sent to developer support, not round an endless Try again.
    it('a deploy accounts refuses for good offers developer support instead of Try again', async () => {
      accountsKnow = {
        email: 'refused@x.test',
        subOrganizationId: 'sub-rf',
        hasPasskey: false,
        deployed: false,
      };
      (getConsoleUser as jest.Mock).mockResolvedValue({
        exists: true,
        currentWallet: KERNEL,
      });
      deployAnswer = () => answer(403, { error: { code: 'forbidden', message: 'no' } });
      loggedIn('sub-rf');
      render(<SignInPage />);

      enterEmail('refused@x.test');
      await enterCode();

      expect(await screen.findByText("Your wallet isn't ready yet")).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
      expect(
        screen.getByRole('link', { name: 'Contact developer support' }),
      ).toHaveAttribute('href', 'mailto:developer-support@dimo.org');
      expect(Sentry.captureMessage).toHaveBeenCalledWith('Account deploy failed', {
        extra: { error: 'AccountsError forbidden 403' },
      });
      expect(requests().filter((r) => r === deployRequest)).toHaveLength(1);
      expect(getDimoChallenge).not.toHaveBeenCalled();
      expect(saveToken).not.toHaveBeenCalled();
      expect(readSession()).toBeNull();
    });

    // The cookies must not outlive the session key: the time the deploy took
    // comes off what the key had when the code was proven.
    it("a sign-in whose deploy took time sets the cookies' maxAge to the time remaining", async () => {
      accountsKnow = {
        email: 'slowdeploy@x.test',
        subOrganizationId: 'sub-sd',
        hasPasskey: false,
        deployed: false,
      };
      (getConsoleUser as jest.Mock).mockResolvedValue({
        exists: true,
        currentWallet: KERNEL,
      });
      loggedIn('sub-sd');
      const realNow = Date.now.bind(Date);
      let took = 0;
      const clock = jest.spyOn(Date, 'now').mockImplementation(() => realNow() + took);
      const deployed = deployAnswer;
      deployAnswer = () => {
        took = 10 * 60_000; // the deploy took ten minutes
        return deployed();
      };
      try {
        render(<SignInPage />);
        enterEmail('slowdeploy@x.test');
        await enterCode();
        await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/app'));
      } finally {
        clock.mockRestore();
      }

      // A code's key lasts 15 minutes; 10 went on the deploy.
      const [, seconds, accountSession] = (saveToken as jest.Mock).mock.calls[0];
      expect(accountSession).toBe(ACCOUNT_JWT);
      expect(seconds).toBeGreaterThanOrEqual(295);
      expect(seconds).toBeLessThanOrEqual(301);
      expect(seconds).toBeLessThanOrEqual(
        readSession()!.expiry - Math.floor((realNow() + took) / 1000) + 1,
      );
    });
  });

  it('passkey sign-in on a fresh device', async () => {
    accountsKnow = { email: 'pk@x.test', subOrganizationId: 'sub-pk', hasPasskey: true };
    (getConsoleUser as jest.Mock).mockResolvedValue({
      exists: true,
      currentWallet: KERNEL,
    });
    render(<SignInPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Continue with passkey' }));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/app'));
    // No email, no code and no lookup: STAMP_LOGIN against the parent org, then
    // the account the passkey's session belongs to.
    expect(requests()).toEqual([
      `POST ${TURNKEY}/public/v1/submit/stamp_login`,
      `GET ${ACCOUNTS}/api/v2/me`,
    ]);
    const stampLogin = JSON.parse(String(network.mock.calls[0][1]!.body));
    expect(stampLogin).toMatchObject({
      type: 'ACTIVITY_TYPE_STAMP_LOGIN',
      organizationId: PARENT_ORG,
    });
    expect(new Headers(network.mock.calls[1][1]!.headers).get('authorization')).toBe(
      `Bearer ${PASSKEY_JWT}`,
    );
    expect(getConsoleUser).toHaveBeenCalledWith('pk@x.test');
    expect(saveToken).toHaveBeenCalledWith('dimo-token', expect.any(Number), PASSKEY_JWT);
    expect(readSession()).toMatchObject({
      email: 'pk@x.test',
      subOrganizationId: 'sub-pk',
    });
  });

  it('a passkey sign-in for an account with no console account goes on to its onboarding', async () => {
    accountsKnow = {
      email: 'pk2@x.test',
      subOrganizationId: 'sub-pk2',
      hasPasskey: true,
    };
    (getConsoleUser as jest.Mock).mockResolvedValue({
      exists: false,
      currentWallet: null,
    });
    render(<SignInPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Continue with passkey' }));

    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith('/sign-up?flow=build-for'),
    );
    expect(createNewUser).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'pk2@x.test', address: KERNEL }),
      'dimo-token',
      PASSKEY_JWT,
    );
  });

  // Ruling (2026-12-04): there is no email lookup in v2, so a console account
  // older than global accounts learns it after its code is proven. Its code
  // does arrive (accounts sends codes to emails with no account).
  it('console users from before global accounts still see the contact-support message', async () => {
    (getConsoleUser as jest.Mock).mockResolvedValue({
      exists: true,
      currentWallet: '0x00000000000000000000000000000000000000cc',
    });
    login.mockRejectedValueOnce(noAccountFor(emailCodeProof()));
    render(<SignInPage />);

    enterEmail('legacy@x.test');
    await enterCode();

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'This account needs its wallet restored before you can sign in. Please contact developer support.',
      ),
    );
    // Back to the email form, not a code screen; no sign-up, now or later.
    expect(await screen.findByRole('email-input')).toBeInTheDocument();
    expect(screen.queryByText('Sign In')).toBeNull();
    expect(mockPush).not.toHaveBeenCalled();
    expect(requests()).not.toContain(`POST ${ACCOUNTS}/api/v2/accounts`);
    expect(hasProvenCode('legacy@x.test')).toBe(false);
    expect(saveToken).not.toHaveBeenCalled();
    expect(completeUserData).not.toHaveBeenCalled();
  });
});

// NoAccountError.proof holds the session's private key and the verification
// token. Nothing the no-account path logs, reports, tracks, navigates to,
// stores or hands a Server Action may carry them.
describe('the no-account path reports no key or token', () => {
  const said: unknown[] = [];
  const consoleSpies: jest.SpyInstance[] = [];
  beforeEach(() => {
    said.length = 0;
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      consoleSpies.push(
        jest.spyOn(console, method).mockImplementation((...args) => void said.push(args)),
      );
    }
  });
  afterEach(() => consoleSpies.splice(0).forEach((spy) => spy.mockRestore()));

  // Errors spelled out with everything on them, own properties and causes too.
  const spelled = (value: unknown, depth = 0): string => {
    if (depth > 4) return '';
    if (value instanceof Error) {
      const own = Object.getOwnPropertyNames(value).map(
        (name) =>
          `${name}=${spelled((value as unknown as Record<string, unknown>)[name], depth + 1)}`,
      );
      return `${String(value)} ${value.stack ?? ''} ${own.join(' ')} ${spelled(value.cause, depth + 1)}`;
    }
    if (Array.isArray(value)) return value.map((v) => spelled(v, depth + 1)).join(' ');
    if (value && typeof value === 'object') {
      return Object.entries(value)
        .map(([k, v]) => `${k}=${spelled(v, depth + 1)}`)
        .join(' ');
    }
    return String(value);
  };
  const everythingThatLeft = () =>
    spelled([
      said,
      (Sentry.captureException as jest.Mock).mock.calls,
      (Sentry.captureMessage as jest.Mock).mock.calls,
      mockTrackEvent.mock.calls,
      mockPush.mock.calls,
      mockReplace.mock.calls,
      (toast.error as jest.Mock).mock.calls,
      (getConsoleUser as jest.Mock).mock.calls,
      (saveToken as jest.Mock).mock.calls,
      (createNewUser as jest.Mock).mock.calls,
      (completeUserData as jest.Mock).mock.calls,
      (getDimoChallenge as jest.Mock).mock.calls,
      (getDimoToken as jest.Mock).mock.calls,
      JSON.stringify({ ...localStorage }),
      JSON.stringify({ ...sessionStorage }),
      document.cookie,
      window.location.href,
    ]);

  const reachSignUp = async (email: string) => {
    const proof = emailCodeProof();
    (getConsoleUser as jest.Mock).mockResolvedValue({
      exists: false,
      currentWallet: null,
    });
    login.mockRejectedValueOnce(noAccountFor(proof));
    const signIn = render(<SignInPage />);
    enterEmail(email);
    await enterCode();
    await waitFor(() => expect(mockPush).toHaveBeenCalled());
    signIn.unmount();
    mockSearch = `email=${encodeURIComponent(email)}`;
    render(<SignUpPage />);
    return proof;
  };

  it('on a sign-up that succeeds', async () => {
    accountsKnow = {
      email: 'safe1@x.test',
      subOrganizationId: 'sub-s1',
      hasPasskey: true,
    };
    const proof = await reachSignUp('safe1@x.test');
    expect(await screen.findByText('What are you building?')).toBeInTheDocument();

    const left = everythingThatLeft();
    for (const secret of secretsOf(proof)) expect(left).not.toContain(secret);
  });

  it('on a sign-up that accounts refuses, which is reported by name only', async () => {
    accountsKnow = {
      email: 'safe2@x.test',
      subOrganizationId: 'sub-s2',
      hasPasskey: true,
    };
    signUpAnswer = () =>
      answer(400, { error: { code: 'bad_request', message: 'refused' } });
    const proof = await reachSignUp('safe2@x.test');

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/sign-in'));
    expect(Sentry.captureException).not.toHaveBeenCalled();
    expect(Sentry.captureMessage).toHaveBeenCalled();
    const left = everythingThatLeft();
    for (const secret of secretsOf(proof)) expect(left).not.toContain(secret);
    expect(left).not.toContain(ACCOUNT_JWT);
  });
});
