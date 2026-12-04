'use client';

import { createContext } from 'react';
import type { SignupPasskey } from '@dimo-network/transactions/accounts';

// How a sign-in or sign-up step ended, for the page to go on:
// - signed-in: the session is stored. newConsoleUser: the console account was
//   made just now, so onboarding (build-for) comes next.
// - wrong-code: accounts refused the code.
// - no-account: the code was right and the email has no account: sign it up
//   (the proof stays in the browser, in emailCodeSession).
// - needs-support: the email has a console account from before global
//   accounts and no DIMO account: developer support restores it.
// - unknown-passkey: the passkey isn't a DIMO account's.
export type SignInResult =
  | { status: 'signed-in'; newWalletAddress: `0x${string}`; newConsoleUser: boolean }
  | { status: 'wrong-code' }
  | { status: 'no-account' }
  | { status: 'needs-support' }
  | { status: 'unknown-passkey' };

interface IProps {
  // The email the code screens and sign-up are for.
  setEmail: (email: string) => void;
  loginWithPasskey: () => Promise<SignInResult>;
  beginOtpLogin: () => Promise<string>;
  completeOtpLogin: (code: { otp: string; otpId: string }) => Promise<SignInResult>;
  hasProvenCode: () => Promise<boolean>;
  signUpWithProvenCode: (signUp: { passkey?: SignupPasskey }) => Promise<SignInResult>;
  // After AccountNotDeployedError from a sign-in or sign-up step: the deploy
  // again, with the same session, then the rest of that step.
  retryDeploy: () => Promise<SignInResult>;
  handleExternalAuth: (provider: string) => void;
  completeExternalAuth: (
    code: string,
    state: string | null,
  ) => Promise<{ success: boolean; email: string }>;
}

export const AuthContext = createContext<IProps>({
  setEmail: () => {},
  loginWithPasskey: async () => ({ status: 'unknown-passkey' }),
  beginOtpLogin: async () => '',
  completeOtpLogin: async () => ({ status: 'wrong-code' }),
  hasProvenCode: async () => false,
  signUpWithProvenCode: async () => ({ status: 'no-account' }),
  retryDeploy: async () => ({ status: 'wrong-code' }),
  handleExternalAuth: () => {},
  completeExternalAuth: async () => {
    return { success: false, email: '' };
  },
});
