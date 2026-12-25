import type { NextRequest } from 'next/server';
import { readJson } from '@/app/api/auth/sameOrigin';
import { nodeControlRequest } from '@/services/nodeControl/client';
import { invalid, withNode, type NodeRouteParams } from '@/services/nodeControl/route';
import type { JobCommand } from '@/types/node';

const COMMANDS: Record<JobCommand, true> = {
  create: true,
  upgrade: true,
  verify: true,
  destroy: true,
};

export const POST = (request: NextRequest, context: NodeRouteParams) =>
  withNode(
    request,
    context,
    async (token, id) => {
      const { command } = await readJson(request);
      return typeof command === 'string' && Object.hasOwn(COMMANDS, command)
        ? nodeControlRequest(token, 'POST', `/v1/nodes/${id}/jobs`, { command })
        : invalid('command');
    },
    { write: true },
  );
