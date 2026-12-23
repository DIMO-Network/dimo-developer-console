import { useState } from 'react';
import type { Node } from '@/types/node';
import type { GcpConsentState } from '@/utils/nodeLinks';

export interface GcpConsentControl {
  consent: GcpConsentState;
  setAllowDestroy: (allowed: boolean) => void;
  setSupportUntil: (until: string | null) => void;
}

/**
 * The consents every Google Cloud command on the page carries: one instance
 * per page, so no command drops what another one grants. Until the owner
 * changes it, delete stays as the runner last reported it.
 */
export const useGcpConsent = (node: Node): GcpConsentControl => {
  const [allowDestroy, setAllowDestroy] = useState<boolean | null>(null);
  const [supportUntil, setSupportUntil] = useState<string | null>(null);
  return {
    consent: {
      allowDestroy: allowDestroy ?? node.connection.allowDestroy ?? false,
      supportUntil,
    },
    setAllowDestroy,
    setSupportUntil,
  };
};
