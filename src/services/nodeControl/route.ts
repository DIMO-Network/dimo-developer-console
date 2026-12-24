import 'server-only';
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { refuseCrossSite } from '@/app/api/auth/sameOrigin';
import { cookieName } from '@/services/dimoDevAPI';
import { NODES_ENABLED } from '@/utils/featureFlags';
import { PRIVATE_HEADERS } from '@/utils/routeResponses';
import type { Node, NodeControlError } from '@/types/node';
import { nodeControlRequest, type NodeControlResult } from './client';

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

// Every field of a node the browser may see. A Record of the type, so a new one
// is a compile error here: anything else node-control adds for itself or its
// operators, such as an AWS error in full, stays on the server.
const NODE_KEYS: Record<keyof Node, true> = {
  id: true,
  state: true,
  mode: true,
  cloud: true,
  region: true,
  hostname: true,
  hostnameState: true,
  hosts: true,
  records: true,
  release: true,
  availableRelease: true,
  channel: true,
  maintenanceWindow: true,
  connection: true,
  templateVersion: true,
  lastHeartbeatAt: true,
  certificateNotAfter: true,
  createdAt: true,
  exportUntil: true,
  notifyEmail: true,
  stateMessage: true,
  connectUrl: true,
  aws: true,
  gcp: true,
};

const publicNode = (node: unknown): unknown =>
  node && typeof node === 'object'
    ? Object.fromEntries(
        Object.entries(node).filter(([key]) => Object.hasOwn(NODE_KEYS, key)),
      )
    : node;

/** An answer that is a node, or a list of them, with only the fields above. */
export const publicNodes = async (
  answer: Promise<NodeControlResult<unknown>>,
): Promise<NodeControlResult<unknown>> => {
  const result = await answer;
  if (!result.ok) return result;
  const { data } = result;
  return {
    ...result,
    data: Array.isArray(data) ? data.map(publicNode) : publicNode(data),
  };
};

export type NodeRouteParams = { params: Promise<{ id: string }> };

// As node-control says it: no node has a name of another form.
export const NOT_FOUND: NodeControlResult<never> = {
  ok: false,
  status: 404,
  code: 'not-found',
  message: '',
};

/** withNodeControl for a route under /api/nodes/[id]: a bad id goes no further. */
export const withNode = async (
  request: NextRequest,
  { params }: NodeRouteParams,
  run: (token: string, id: string) => Promise<NodeControlResult<unknown>>,
  opts?: { write?: boolean },
): Promise<NextResponse> => {
  const id = nodeIdParam((await params).id);
  return withNodeControl(
    request,
    async (token) => (id === null ? NOT_FOUND : run(token, id)),
    opts,
  );
};

/** A value the console refuses itself, before node-control is asked. */
export const invalid = (field: string): NodeControlResult<never> => ({
  ok: false,
  status: 400,
  code: 'invalid',
  message: '',
  field,
});

/** POST /api/nodes/[id]/<action>, which takes no arguments. */
export const nodeAction =
  (action: string, { answersNode = false }: { answersNode?: boolean } = {}) =>
  (request: NextRequest, context: NodeRouteParams) =>
    withNode(
      request,
      context,
      (token, id) => {
        const answer = nodeControlRequest(token, 'POST', `/v1/nodes/${id}/${action}`, {});
        return answersNode ? publicNodes(answer) : answer;
      },
      { write: true },
    );
