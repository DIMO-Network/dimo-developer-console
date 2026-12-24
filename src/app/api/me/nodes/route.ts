import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { nodeControlRequest } from '@/services/nodeControl/client';
import { cookieName } from '@/services/dimoDevAPI';
import { NODES_ENABLED } from '@/utils/featureFlags';
import { PRIVATE_HEADERS } from '@/utils/routeResponses';

const answer = (allowed: boolean, hasNodes: boolean, status = 200) =>
  NextResponse.json({ allowed, hasNodes }, { status, headers: PRIVATE_HEADERS });

// Whether this account may deploy a node, which only node-control decides. An
// account that may not can still have nodes from before, and keeps the pages
// to manage them. A retired node counts too: its page says what may still be in
// the owner's cloud account and cost money.
// hasNodes is only looked up for such an account.
export async function GET() {
  if (!NODES_ENABLED) {
    return NextResponse.json(
      { code: 'not-found' },
      { status: 404, headers: PRIVATE_HEADERS },
    );
  }
  const token = (await cookies()).get(cookieName)?.value;
  if (!token) return answer(false, false, 401);

  const access = await nodeControlRequest<{ allowed: boolean }>(
    token,
    'GET',
    '/v1/me/nodes',
  );
  if (access.ok) return answer(true, false);
  if (access.status === 401) return answer(false, false, 401);
  if (access.status !== 403 || access.code !== 'not-allowed') {
    return answer(false, false, 502);
  }

  const nodes = await nodeControlRequest<unknown[]>(token, 'GET', '/v1/nodes');
  if (!nodes.ok || !Array.isArray(nodes.data)) {
    // An owner must not read that nodes aren't for them: it isn't known.
    return answer(false, false, nodes.status === 401 ? 401 : 502);
  }
  return answer(false, nodes.data.length > 0);
}
