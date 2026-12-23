import 'server-only';
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { refuseCrossSite } from '@/app/api/auth/sameOrigin';
import { cookieName } from '@/services/dimoDevAPI';
import { NODES_ENABLED } from '@/utils/featureFlags';
import { PRIVATE_HEADERS } from '@/utils/routeResponses';
import type { NodeControlError } from '@/types/node';
import type { NodeControlResult } from './client';

const NODE_ID_RE = /^[a-z][a-z0-9-]{1,18}[a-z0-9]$/;

/** The node id in a path segment, or null: nothing else reaches the upstream path. */
export const nodeIdParam = (raw: string): string | null => {
  try {
    const id = decodeURIComponent(raw);
    return NODE_ID_RE.test(id) ? id : null;
  } catch {
    return null;
  }
};

export const nodeError = (status: number, code: string, field?: string, message = '') =>
  NextResponse.json(
    { code, message, ...(field ? { field } : {}) } satisfies NodeControlError,
    { status, headers: PRIVATE_HEADERS },
  );

/**
 * The gate and the answer every /api/nodes route shares. Order matters: the
 * flag first, then the cross-site check for writes, then the session.
 */
export const withNodeControl = async (
  request: NextRequest,
  run: (token: string) => Promise<NodeControlResult<unknown>>,
  { write = false, successStatus }: { write?: boolean; successStatus?: number } = {},
): Promise<NextResponse> => {
  if (!NODES_ENABLED) return nodeError(404, 'not-found');
  const refused = write ? refuseCrossSite(request) : null;
  if (refused) return refused;
  const token = (await cookies()).get(cookieName)?.value;
  if (!token) return nodeError(401, 'unauthenticated');

  const result = await run(token);
  if (result.ok) {
    return NextResponse.json(result.data, {
      status: successStatus ?? result.status,
      headers: PRIVATE_HEADERS,
    });
  }
  // A refusal is node-control's to word: its code and message go through
  // (utils/nodeErrors reads the fixed wrong-state messages). A failure of its
  // own says nothing useful to a browser, so it becomes one fixed message.
  if (result.status >= 400 && result.status < 500) {
    return nodeError(result.status, result.code, result.field, result.message);
  }
  const status = result.status === 503 ? 503 : 502;
  return nodeError(
    status,
    status === 503 ? 'unavailable' : 'unreachable',
    undefined,
    'Could not reach node-control',
  );
};
