import type { NextRequest } from 'next/server';
import { readJson } from '@/app/api/auth/sameOrigin';
import { nodeControlRequest } from '@/services/nodeControl/client';
import { withNodeControl } from '@/services/nodeControl/route';
import type { CreateNodeInput } from '@/types/node';

// Every key a create may carry. A Record of the type, so a new one is a
// compile error here rather than silently dropped.
const CREATE_KEYS: Record<keyof CreateNodeInput, true> = {
  nodeId: true,
  mode: true,
  cloud: true,
  region: true,
  notifyEmail: true,
  hostname: true,
  gcpProject: true,
  adminPrincipalArn: true,
  awsAccountId: true,
};

export const GET = (request: NextRequest) =>
  withNodeControl(request, (token) => nodeControlRequest(token, 'GET', '/v1/nodes'));

export const POST = (request: NextRequest) =>
  withNodeControl(
    request,
    async (token) => {
      const body = await readJson(request);
      const input = Object.fromEntries(
        Object.entries(body).filter(([key]) => Object.hasOwn(CREATE_KEYS, key)),
      );
      return nodeControlRequest(token, 'POST', '/v1/nodes', input);
    },
    { write: true, successStatus: 201 },
  );
