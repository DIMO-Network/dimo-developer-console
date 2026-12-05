'use client';
import { useState } from 'react';
import * as Sentry from '@sentry/nextjs';
import type { SignInResult } from '@/context/AuthContext';
import { useAuth } from '@/hooks/useAuth';
import { AccountNotDeployedError } from '@/services/emailCodeErrors';

// The "wallet isn't ready" state of a sign-in or sign-up screen. `caught` takes
// a step's error: true when the account's deploy failed, which is reported by
// name only and shows the state (DeployFailed). `refused`: accounts refused
// the deploy for good, so the state offers developer support, not a retry.
// `retry` deploys again with the same session (AuthProvider.retryDeploy) and
// answers how the step ended, or null when the deploy failed again. Anything
// else it throws, for the screen's own handling.
export const useDeployRetry = () => {
  const { retryDeploy } = useAuth();
  const [notDeployed, setNotDeployed] = useState(false);
  const [refused, setRefused] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const caught = (error: unknown): boolean => {
    if (!(error instanceof AccountNotDeployedError)) return false;
    Sentry.captureMessage('Account deploy failed', { extra: { error: error.reason } });
    setRefused(error.refused);
    setNotDeployed(true);
    return true;
  };

  const retry = async (): Promise<SignInResult | null> => {
    setRetrying(true);
    try {
      const result = await retryDeploy();
      setNotDeployed(false);
      return result;
    } catch (error) {
      if (caught(error)) return null;
      setNotDeployed(false);
      throw error;
    } finally {
      setRetrying(false);
    }
  };

  return { notDeployed, refused, retrying, caught, retry };
};

export default useDeployRetry;
