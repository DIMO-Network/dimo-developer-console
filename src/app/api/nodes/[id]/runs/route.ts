import type { NextRequest } from 'next/server';
import { nodeControlRequest } from '@/services/nodeControl/client';
import { withNode, type NodeRouteParams } from '@/services/nodeControl/route';

export const GET = (request: NextRequest, context: NodeRouteParams) =>
  withNode(request, context, (token, id) =>
    nodeControlRequest(token, 'GET', `/v1/nodes/${id}/runs`),
  );
