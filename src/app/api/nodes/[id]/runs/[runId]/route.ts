import type { NextRequest } from 'next/server';
import { nodeControlRequest } from '@/services/nodeControl/client';
import { invalid, withNode } from '@/services/nodeControl/route';
import type { RunWithEvents } from '@/types/node';

const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export const GET = (
  request: NextRequest,
  context: { params: Promise<{ id: string; runId: string }> },
) =>
  withNode(request, context, async (token, id) => {
    const { runId } = await context.params;
    if (!UUID_RE.test(runId)) return invalid('runId');
    const result = await nodeControlRequest<RunWithEvents>(
      token,
      'GET',
      `/v1/runs/${runId}`,
    );
    // node-control answers for any run of the caller's; this page is one node's.
    return result.ok && result.data?.nodeId !== id
      ? { ok: false, status: 404, code: 'not-found', message: '' }
      : result;
  });
