/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server';

jest.mock('@/utils/featureFlags', () => ({ NODES_ENABLED: true }));
jest.mock('@/services/nodeControl/client', () => ({ nodeControlRequest: jest.fn() }));
jest.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === 'session-token' ? { name, value: 'tok' } : undefined,
  }),
}));

import { nodeControlRequest } from '@/services/nodeControl/client';
import * as nodes from '@/app/api/nodes/route';
import * as node from '@/app/api/nodes/[id]/route';
import * as runs from '@/app/api/nodes/[id]/runs/route';
import * as run from '@/app/api/nodes/[id]/runs/[runId]/route';
import * as jobs from '@/app/api/nodes/[id]/jobs/route';
import * as connect from '@/app/api/nodes/[id]/connect/route';
import * as retire from '@/app/api/nodes/[id]/retire/route';
import * as recordsCheck from '@/app/api/nodes/[id]/records/check/route';
import * as connectCode from '@/app/api/nodes/[id]/connect-code/route';

const upstream = jest.mocked(nodeControlRequest);
const RUN_ID = '0b6f1c1e-7f0f-4a55-9d9b-0f0f5a1c2d3e';

const request = (
  method = 'GET',
  body?: unknown,
  origin = 'https://console.test',
): NextRequest =>
  new NextRequest('https://console.test/api/nodes', {
    method,
    headers: { origin, 'host': 'console.test', 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const on = (id = 'acme-fleet') => ({ params: Promise.resolve({ id }) });

const CREATE = {
  nodeId: 'acme-fleet',
  mode: 'byo',
  cloud: 'aws',
  region: 'us-east-2',
  hostname: 'nodes.acme.com',
  notifyEmail: 'ops@acme.com',
  awsAccountId: '441023871190',
};
const WINDOW = { weekday: 2, startHourUTC: 3, durationHours: 4 };

// The writes under one node, with a body each accepts.
const NODE_WRITES: [string, (origin?: string) => Promise<Response>][] = [
  [
    'PATCH /api/nodes/[id]',
    (origin) => node.PATCH(request('PATCH', { channel: 'slow' }, origin), on()),
  ],
  ['jobs', (origin) => jobs.POST(request('POST', { command: 'verify' }, origin), on())],
  ['connect', (origin) => connect.POST(request('POST', {}, origin), on())],
  ['retire', (origin) => retire.POST(request('POST', {}, origin), on())],
  ['records/check', (origin) => recordsCheck.POST(request('POST', {}, origin), on())],
  ['connect-code', (origin) => connectCode.POST(request('POST', {}, origin), on())],
];

beforeEach(() => {
  upstream.mockReset();
  upstream.mockResolvedValue({ ok: true, status: 200, data: {} });
});

describe('/api/nodes', () => {
  it('GET lists the nodes', async () => {
    upstream.mockResolvedValue({ ok: true, status: 200, data: [{ id: 'a-node' }] });
    const response = await nodes.GET(request());
    expect(upstream).toHaveBeenCalledWith('tok', 'GET', '/v1/nodes');
    expect(await response.json()).toEqual([{ id: 'a-node' }]);
  });

  it("keeps node-control's own fields out of the browser, in every answer with a node", async () => {
    const data = {
      id: 'acme-fleet',
      state: 'failed',
      lastError: 'arn:aws:iam::111111111111:role/x is not authorized',
    };
    const shown = { id: 'acme-fleet', state: 'failed' };
    upstream.mockResolvedValue({ ok: true, status: 200, data: [data] });
    expect(await (await nodes.GET(request())).json()).toEqual([shown]);
    upstream.mockResolvedValue({ ok: true, status: 200, data });
    for (const answer of [
      node.GET(request(), on()),
      node.PATCH(request('PATCH', { channel: 'slow' }), on()),
      retire.POST(request('POST', {}), on()),
      connectCode.POST(request('POST', {}), on()),
    ]) {
      expect(await (await answer).json()).toEqual(shown);
    }
  });

  it('POST forwards only create keys', async () => {
    const response = await nodes.POST(
      request('POST', { ...CREATE, price: 5, toString: 1 }),
    );
    expect(upstream).toHaveBeenCalledWith('tok', 'POST', '/v1/nodes', CREATE, {
      timeoutMs: 45_000,
    });
    // The function outlives its own wait for node-control.
    expect(nodes.maxDuration * 1000).toBeGreaterThan(45_000);
    expect(response.status).toBe(201);
  });

  it('passes 409 limit-reached through on create', async () => {
    upstream.mockResolvedValue({
      ok: false,
      status: 409,
      code: 'limit-reached',
      message: 'limit',
    });
    const response = await nodes.POST(request('POST', CREATE));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'limit-reached' });
  });
});

describe('/api/nodes/[id]', () => {
  it('GET reads one node', async () => {
    await node.GET(request(), on());
    expect(upstream).toHaveBeenCalledWith('tok', 'GET', '/v1/nodes/acme-fleet');
  });

  it.each([
    [{ channel: 'internal' }, 'channel'],
    [{ maintenanceWindow: { ...WINDOW, durationHours: 9 } }, 'maintenanceWindow'],
    [{ maintenanceWindow: { ...WINDOW, startHourUTC: 24 } }, 'maintenanceWindow'],
    [{ maintenanceWindow: { ...WINDOW, weekday: 7 } }, 'maintenanceWindow'],
    [{ maintenanceWindow: { startHourUTC: 1, durationHours: 1 } }, 'maintenanceWindow'],
    [{ notifyEmail: '' }, 'notifyEmail'],
    [{ notifyEmail: null }, 'notifyEmail'],
  ])('PATCH refuses %j', async (body, field) => {
    const response = await node.PATCH(request('PATCH', body), on());
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'invalid', field });
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([
    [{ channel: 'slow' }],
    [{ maintenanceWindow: WINDOW }],
    [{ maintenanceWindow: { ...WINDOW, weekday: null } }],
    [{ maintenanceWindow: null }],
    [{ notifyEmail: 'ops@acme.com' }],
  ])('PATCH forwards %j', async (body) => {
    await node.PATCH(request('PATCH', { ...body, state: 'running' }), on());
    expect(upstream).toHaveBeenCalledWith('tok', 'PATCH', '/v1/nodes/acme-fleet', body);
  });

  it.each(['%2E%2E', 'Acme-Fleet'])('has no node called %s', async (id) => {
    const response = await node.GET(request(), on(id));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ code: 'not-found', message: '' });
    expect(upstream).not.toHaveBeenCalled();
  });
});

describe('runs', () => {
  it('lists the runs', async () => {
    await runs.GET(request(), on());
    expect(upstream).toHaveBeenCalledWith('tok', 'GET', '/v1/nodes/acme-fleet/runs');
  });

  const getRun = (runId: string) =>
    run.GET(request(), { params: Promise.resolve({ id: 'acme-fleet', runId }) });

  it('reads a run of this node', async () => {
    upstream.mockResolvedValue({ ok: true, status: 200, data: { nodeId: 'acme-fleet' } });
    expect((await getRun(RUN_ID)).status).toBe(200);
    expect(upstream).toHaveBeenCalledWith('tok', 'GET', `/v1/runs/${RUN_ID}`);
  });

  it('answers 404 when the run belongs to another node', async () => {
    upstream.mockResolvedValue({
      ok: true,
      status: 200,
      data: { nodeId: 'other', message: 'secret' },
    });
    const response = await getRun(RUN_ID);
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain('secret');
  });

  it('refuses a run id that is not a UUID', async () => {
    expect((await getRun('../nodes')).status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });
});

describe('writes', () => {
  it('jobs forwards the command alone', async () => {
    await jobs.POST(request('POST', { command: 'upgrade', image: 'evil' }), on());
    expect(upstream).toHaveBeenCalledWith('tok', 'POST', '/v1/nodes/acme-fleet/jobs', {
      command: 'upgrade',
    });
  });

  it.each(['drift', 'preview', 'constructor', undefined])(
    'jobs refuses command %s',
    async (command) => {
      const response = await jobs.POST(request('POST', { command }), on());
      expect(response.status).toBe(400);
      expect(upstream).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['connect', connect.POST],
    ['retire', retire.POST],
    ['records/check', recordsCheck.POST],
    ['connect-code', connectCode.POST],
  ])('%s sends an empty body', async (action, post) => {
    await post(request('POST', { anything: 1 }), on());
    expect(upstream).toHaveBeenCalledWith(
      'tok',
      'POST',
      `/v1/nodes/acme-fleet/${action}`,
      {},
    );
  });

  it.each([
    ...NODE_WRITES,
    [
      'POST /api/nodes',
      (origin?: string) => nodes.POST(request('POST', CREATE, origin)),
    ] as (typeof NODE_WRITES)[number],
  ])('%s refuses a cross-site origin', async (_name, write) => {
    expect((await write('https://evil.test')).status).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("passes node-control's 409 wrong-state through", async () => {
    upstream.mockResolvedValue({
      ok: false,
      status: 409,
      code: 'wrong-state',
      message: 'node not connected',
    });
    const response = await jobs.POST(request('POST', { command: 'destroy' }), on());
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      code: 'wrong-state',
      message: 'node not connected',
    });
  });

  it.each(NODE_WRITES)(
    "answers 404 for another owner's node on %s",
    async (_name, write) => {
      upstream.mockResolvedValue({
        ok: false,
        status: 404,
        code: 'not-found',
        message: 'node not found',
      });
      const response = await write();
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({
        code: 'not-found',
        message: 'node not found',
      });
    },
  );
});
