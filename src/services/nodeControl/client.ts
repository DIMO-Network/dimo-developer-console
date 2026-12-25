import 'server-only';
import { DEFAULT_TIMEOUT_MS, fetchWithTimeout } from '@/utils/fetchWithTimeout';

export type NodeControlResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; code: string; message: string; field?: string };

const UNREACHABLE = {
  ok: false,
  status: 502,
  code: 'unreachable',
  message: 'Could not reach node-control',
} as const;

const text = (value: unknown, fallback: string) =>
  typeof value === 'string' && value !== '' ? value : fallback;

/**
 * One call to node-control's console API as the signed-in user. Nodes belong
 * to the person, so no active-team header is sent. A failure to reach it, or
 * an answer that isn't JSON, is a fixed message: the transport's own text
 * (hosts, ports) stays here.
 */
export const nodeControlRequest = async <T>(
  token: string,
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  body?: unknown,
  { timeoutMs = DEFAULT_TIMEOUT_MS }: { timeoutMs?: number } = {},
): Promise<NodeControlResult<T>> => {
  const baseUrl = process.env.NODE_CONTROL_URL;
  if (!baseUrl) {
    return {
      ok: false,
      status: 503,
      code: 'unconfigured',
      message: 'node-control is not configured',
    };
  }

  let response: Response;
  let json: unknown;
  try {
    response = await fetchWithTimeout(
      `${baseUrl.replace(/\/+$/, '')}${path}`,
      {
        method,
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      { timeoutMs, label: 'node-control' },
    );
    json = await response.json().catch(() => undefined);
  } catch {
    return UNREACHABLE;
  }

  if (response.ok) {
    return json === undefined
      ? UNREACHABLE
      : { ok: true, status: response.status, data: json as T };
  }
  const error = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
  return {
    ok: false,
    status: response.status,
    code: text(error.code, 'unknown'),
    message: text(error.message, 'node-control refused the request'),
    ...(typeof error.field === 'string' ? { field: error.field } : {}),
  };
};
