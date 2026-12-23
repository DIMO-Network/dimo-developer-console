import type { NextRequest } from 'next/server';
import { readJson } from '@/app/api/auth/sameOrigin';
import { nodeControlRequest } from '@/services/nodeControl/client';
import { publicNodes, withNodeControl } from '@/services/nodeControl/route';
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

// A create writes the name to node-control's permanent log and mints a token,
// so it takes longer than a read. Giving up early leaves the owner without an
// answer while the node is made; the function has to outlive the wait.
const CREATE_TIMEOUT_MS = 45_000;
export const maxDuration = 60;

export const GET = (request: NextRequest) =>
  withNodeControl(request, (token) =>
    publicNodes(nodeControlRequest(token, 'GET', '/v1/nodes')),
  );

export const POST = (request: NextRequest) =>
  withNodeControl(
    request,
    async (token) => {
      const body = await readJson(request);
      const input = Object.fromEntries(
        Object.entries(body).filter(([key]) => Object.hasOwn(CREATE_KEYS, key)),
      );
      return nodeControlRequest(token, 'POST', '/v1/nodes', input, {
        timeoutMs: CREATE_TIMEOUT_MS,
      });
    },
    { write: true, successStatus: 201 },
  );
