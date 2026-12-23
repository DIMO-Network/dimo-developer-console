import { useState } from 'react';
import type { Node } from '@/types/node';
import type { GcpConsentState } from '@/utils/nodeLinks';

export interface GcpConsentControl {
  consent: GcpConsentState;
  // The runner's last report, as node-control tells it.
  destroyAllowedNow: boolean;
  setAllowDestroy: (allowed: boolean) => void;
  setSupportUntil: (until: string | null) => void;
}

/**
 * The consents every Google Cloud command on the page carries: one instance
 * per page, so no command drops what another one grants. Both start off, even
 * where the runner allows deleting now: that is node-control's word, and a
 * consent goes into a command only when the owner gives it here.
 */
export const useGcpConsent = (node: Node): GcpConsentControl => {
  const [allowDestroy, setAllowDestroy] = useState(false);
  const [supportUntil, setSupportUntil] = useState<string | null>(null);
  return {
    consent: { allowDestroy, supportUntil },
    destroyAllowedNow: !!node.connection.allowDestroy,
    setAllowDestroy,
    setSupportUntil,
  };
};
