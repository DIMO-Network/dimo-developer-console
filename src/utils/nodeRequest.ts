import { CLIENT_TIMEOUT_MS, fetchWithTimeout } from '@/utils/fetchWithTimeout';
import { HttpError } from '@/utils/httpError';

/** A failed call to /api/nodes, with what nodeErrors.ts needs to word it. */
export class NodeActionError extends HttpError {
  readonly code: string;
  readonly field?: string;
  // node-control's own message. Never shown: nodeErrors.ts tells the fixed
  // wrong-state messages apart by it.
  readonly upstreamMessage?: string;

  constructor(
    status: number,
    { code, field, message }: { code?: unknown; field?: unknown; message?: unknown },
  ) {
    super(status, `node request failed with ${status}`);
    this.name = 'NodeActionError';
    this.code = typeof code === 'string' ? code : 'unknown';
    if (typeof field === 'string') this.field = field;
    if (typeof message === 'string') this.upstreamMessage = message;
  }
}

/** The code of a write that wasn't sent: the browser has no connection. */
export const OFFLINE = 'offline';

/** Any thrown value as an error nodeErrorKey can word. */
export const asNodeError = (error: unknown): NodeActionError =>
  error instanceof NodeActionError ? error : new NodeActionError(0, {});

/**
 * Whether a write may have gone through although it failed: no answer, one that
 * can't be read, or a server's failure. A 4xx is node-control saying no.
 */
export const mayHaveWorked = ({ status, code }: NodeActionError): boolean =>
  (status === 0 && code !== OFFLINE) || status >= 500;

/** One call to the console's own node routes. One that gets no answer ends. */
export const nodeRequest = async <T>(
  path: string,
  method: 'GET' | 'POST' | 'PATCH' = 'GET',
  body?: unknown,
  timeoutMs: number = CLIENT_TIMEOUT_MS,
): Promise<T> => {
  // Said at once, and certain: nothing goes out.
  if (method !== 'GET' && !navigator.onLine) {
    throw new NodeActionError(0, { code: OFFLINE });
  }
  const response = await fetchWithTimeout(
    path,
    method === 'GET'
      ? {}
      : {
          method,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body ?? {}),
        },
    { timeoutMs, label: 'node routes' },
  );
  if (!response.ok) {
    const error = (await response.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    throw new NodeActionError(response.status, error ?? {});
  }
  return (await response.json()) as T;
};
