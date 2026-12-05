'use client';
import { useCallback, useEffect, useState } from 'react';
import { CODE_RESEND_SECONDS } from '@/services/emailCodeErrors';

// Seconds until another code may be sent, counted from the last one sent
// (`start`), for a resend button's countdown: accounts answers a code asked
// for sooner with a decoy and sends nothing. 0 before any code was sent.
export const useResendCountdown = (seconds: number = CODE_RESEND_SECONDS) => {
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const secondsLeft =
    sentAt === null ? 0 : Math.max(0, Math.ceil((sentAt + seconds * 1000 - now) / 1000));
  const waiting = secondsLeft > 0;

  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [waiting]);

  const start = useCallback(() => {
    const at = Date.now();
    setSentAt(at);
    setNow(at);
  }, []);

  return { secondsLeft, start };
};
