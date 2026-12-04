'use client';
import { createContext, useContext } from 'react';
import type { TurnkeyCredential } from '@/services/consoleSignIn';
import type { CodeAccount } from '@/services/emailCodeSession';

// What the recovery steps hand on to each other, kept by the page (View): the
// email, the emailed code's handle, the session the code opened, and the
// account it signed in to (for one that moved to accounts v2, which the v1
// lookup answers "no account" for).
export interface RecoveryFlow {
  email: string | null;
  codeHandle: string | null;
  credential: TurnkeyCredential | null;
  account: CodeAccount | null;
}

export const EMPTY_RECOVERY: RecoveryFlow = {
  email: null,
  codeHandle: null,
  credential: null,
  account: null,
};

export const RecoveryFlowContext = createContext<{
  recovery: RecoveryFlow;
  updateRecovery: (next: Partial<RecoveryFlow>) => void;
  // Back to the email form, with nothing kept.
  restart: () => void;
}>({ recovery: EMPTY_RECOVERY, updateRecovery: () => {}, restart: () => {} });

export const useRecoveryFlow = () => useContext(RecoveryFlowContext);
