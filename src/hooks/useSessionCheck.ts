import { useCallback } from 'react';
import { useGlobalAccount } from '@/hooks/useGlobalAccount';

const CHECK_EVERY_MS = 30_000;
let lastCheckAt = -Infinity;

/**
 * What to do with a 401 from a nodes route: ask whether the session is really
 * over, at most once per 30 seconds for the whole page. The check opens the
 * console's own dialog when it is; nothing here signs anyone out.
 */
export const useSessionCheck = () => {
  const { validateCurrentSession } = useGlobalAccount();
  return useCallback(
    (error: unknown) => {
      if ((error as { status?: unknown } | null)?.status !== 401) return;
      const now = Date.now();
      if (now - lastCheckAt < CHECK_EVERY_MS) return;
      lastCheckAt = now;
      validateCurrentSession().catch(() => undefined);
    },
    [validateCurrentSession],
  );
};
