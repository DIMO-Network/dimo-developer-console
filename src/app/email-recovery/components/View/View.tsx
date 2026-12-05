'use client';
import './View.css';
import { useErrorHandler } from '@/hooks/useErrorHandler';
import {
  EmailRecoveryForm,
  RecoveryCode,
  RewirePasskey,
} from '@/app/email-recovery/components';
import {
  EMPTY_RECOVERY,
  RecoveryFlowContext,
  type RecoveryFlow,
} from '@/app/email-recovery/components/RecoveryFlowContext';
import { useRouter } from 'next/navigation';
import { useCallback, useMemo, useState } from 'react';

const emailRecoveryFlows = {
  'email-form': {
    Component: EmailRecoveryForm,
    order: 1,
  },
  'enter-code': {
    Component: RecoveryCode,
    order: 2,
  },
  'rewire-passkey': {
    Component: RewirePasskey,
    order: 3,
  },
};

export const View = () => {
  useErrorHandler();
  const router = useRouter();
  // Always from the email: recovery emails a code now, and the links older
  // emails carry (?flow=rewire-passkey&token=...) open nothing.
  const [flow, setFlow] = useState('email-form');
  const [recovery, setRecovery] = useState<RecoveryFlow>(EMPTY_RECOVERY);
  const updateRecovery = useCallback(
    (next: Partial<RecoveryFlow>) => setRecovery((current) => ({ ...current, ...next })),
    [],
  );
  const restart = useCallback(() => {
    setRecovery(EMPTY_RECOVERY);
    setFlow('email-form');
  }, []);
  const recoveryFlow = useMemo(
    () => ({ recovery, updateRecovery, restart }),
    [recovery, updateRecovery, restart],
  );
  const { Component: EmailRecoveryFlow } =
    emailRecoveryFlows[flow as keyof typeof emailRecoveryFlows] ??
    emailRecoveryFlows['email-form'];

  // The steps hand on what they found through RecoveryFlowContext.
  const handleNext = (actualFlow: string) => {
    const currentProcess =
      emailRecoveryFlows[actualFlow as keyof typeof emailRecoveryFlows];
    const processes = Object.keys(emailRecoveryFlows).reduce(
      (acc, elm) => ({
        ...acc,
        [emailRecoveryFlows[elm as keyof typeof emailRecoveryFlows].order]: elm,
      }),
      {},
    );

    const nextProcess =
      processes[(currentProcess.order + 1) as keyof typeof processes] ?? 'complete';
    if (nextProcess !== 'complete') setFlow(nextProcess);
    else router.replace('/sign-in');
  };

  return (
    <RecoveryFlowContext.Provider value={recoveryFlow}>
      <div className="email-recovery">
        <div className="email-recovery__content">
          {EmailRecoveryFlow && <EmailRecoveryFlow onNext={handleNext} />}
        </div>
      </div>
    </RecoveryFlowContext.Provider>
  );
};

export default View;
