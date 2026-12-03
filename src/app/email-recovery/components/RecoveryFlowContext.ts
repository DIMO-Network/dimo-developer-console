'use client';
import { createContext, useContext } from 'react';
import type { TurnkeyCredential } from '@/services/consoleSignIn';

// What the recovery steps hand on to each other, kept by the page (View): the
// email, the emailed code's handle, and the session the code opened.
export interface RecoveryFlow {
  email: string | null;
  codeHandle: string | null;
  credential: TurnkeyCredential | null;
}

export const EMPTY_RECOVERY: RecoveryFlow = {
  email: null,
  codeHandle: null,
  credential: null,
};

export const RecoveryFlowContext = createContext<{
  recovery: RecoveryFlow;
  updateRecovery: (next: Partial<RecoveryFlow>) => void;
  // Back to the email form, with nothing kept.
  restart: () => void;
}>({ recovery: EMPTY_RECOVERY, updateRecovery: () => {}, restart: () => {} });

export const useRecoveryFlow = () => useContext(RecoveryFlowContext);
