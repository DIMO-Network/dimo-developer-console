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

/** Any thrown value as an error nodeErrorKey can word. */
export const asNodeError = (error: unknown): NodeActionError =>
  error instanceof NodeActionError ? error : new NodeActionError(0, {});

/** One call to the console's own node routes. */
export const nodeRequest = async <T>(
  path: string,
  method: 'GET' | 'POST' | 'PATCH' = 'GET',
  body?: unknown,
): Promise<T> => {
  const response = await (method === 'GET'
    ? fetch(path)
    : fetch(path, {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body ?? {}),
      }));
  if (!response.ok) {
    const error = (await response.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    throw new NodeActionError(response.status, error ?? {});
  }
  return (await response.json()) as T;
};
