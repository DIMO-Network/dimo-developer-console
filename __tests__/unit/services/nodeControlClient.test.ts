/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server';

const flags = { NODES_ENABLED: true };
jest.mock('@/utils/featureFlags', () => ({
  get NODES_ENABLED() {
    return flags.NODES_ENABLED;
  },
}));
const jar = new Map<string, string>();
jest.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
  }),
}));

import { nodeControlRequest } from '@/services/nodeControl/client';
import { nodeIdParam, withNodeControl } from '@/services/nodeControl/route';

const reply = (status: number, body: unknown) =>
  ({ ok: status < 400, status, json: async () => body }) as Response;
const fetchMock = jest.fn();
const originalFetch = global.fetch;

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
  process.env.NODE_CONTROL_URL = 'https://nc.test/';
  flags.NODES_ENABLED = true;
  jar.clear();
  jar.set('session-token', 'tok');
});
afterAll(() => {
  global.fetch = originalFetch;
  delete process.env.NODE_CONTROL_URL;
});

describe('nodeControlRequest', () => {
  it('returns 503 unconfigured when NODE_CONTROL_URL is unset', async () => {
    delete process.env.NODE_CONTROL_URL;
    expect(await nodeControlRequest('tok', 'GET', '/v1/nodes')).toMatchObject({
      ok: false,
      status: 503,
      code: 'unconfigured',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends Authorization and JSON body on POST', async () => {
    fetchMock.mockResolvedValue(reply(201, { nodeId: 'acme-fleet' }));
    const result = await nodeControlRequest('tok', 'POST', '/v1/nodes', { a: 1 });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://nc.test/v1/nodes',
      expect.objectContaining({
        method: 'POST',
        cache: 'no-store',
        body: '{"a":1}',
        headers: expect.objectContaining({
          'Authorization': 'Bearer tok',
          'Content-Type': 'application/json',
        }),
      }),
    );
    expect(result).toEqual({ ok: true, status: 201, data: { nodeId: 'acme-fleet' } });
  });

  it.each(['id-taken', 'limit-reached'])('passes a 409 %s body through', async (code) => {
    fetchMock.mockResolvedValue(reply(409, { code, message: 'no', field: 'nodeId' }));
    expect(await nodeControlRequest('tok', 'POST', '/v1/nodes', {})).toEqual({
      ok: false,
      status: 409,
      code,
      message: 'no',
      field: 'nodeId',
    });
  });

  it('maps a timeout to 502 unreachable without the upstream text', async () => {
    jest.useFakeTimers();
    try {
      fetchMock.mockImplementation(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) =>
            init.signal!.addEventListener('abort', () =>
              reject(new Error('socket 10.0.0.1 aborted')),
            ),
          ),
      );
      const pending = nodeControlRequest('tok', 'GET', '/v1/nodes');
      await jest.advanceTimersByTimeAsync(8_000);
      const result = await pending;
      expect(result).toMatchObject({ ok: false, status: 502, code: 'unreachable' });
      expect(JSON.stringify(result)).not.toContain('10.0.0.1');
    } finally {
      jest.useRealTimers();
    }
  });

  it('treats a 2xx with an unparsable body as 502 unreachable', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('Unexpected token <');
      },
    });
    expect(await nodeControlRequest('tok', 'GET', '/v1/nodes')).toMatchObject({
      ok: false,
      status: 502,
      code: 'unreachable',
    });
  });
});

describe('withNodeControl', () => {
  const request = (origin = 'https://console.test') =>
    new NextRequest('https://console.test/api/nodes', {
      method: 'POST',
      headers: {
        'origin': origin,
        'host': 'console.test',
        'content-type': 'application/json',
      },
    });
  const run = jest.fn();
  beforeEach(() => run.mockResolvedValue({ ok: true, status: 202, data: {} }));

  it('answers 404 with the flag off', async () => {
    flags.NODES_ENABLED = false;
    expect((await withNodeControl(request(), run)).status).toBe(404);
    expect(run).not.toHaveBeenCalled();
  });

  it('answers 403 for a cross-site write', async () => {
    const response = await withNodeControl(request('https://evil.test'), run, {
      write: true,
    });
    expect(response.status).toBe(403);
    expect(run).not.toHaveBeenCalled();
  });

  it('answers 401 without a cookie', async () => {
    jar.clear();
    const response = await withNodeControl(request(), run);
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: 'unauthenticated' });
    expect(run).not.toHaveBeenCalled();
  });

  it('passes the session token, and answers with the upstream or the given status', async () => {
    const response = await withNodeControl(request(), run, { write: true });
    expect(run).toHaveBeenCalledWith('tok');
    expect(response.status).toBe(202);
    const created = await withNodeControl(request(), run, { successStatus: 201 });
    expect(created.status).toBe(201);
  });

  it.each([
    [500, 'internal', 502, 'unreachable'],
    [503, 'unavailable', 503, 'unavailable'],
    [503, 'unconfigured', 503, 'unavailable'],
  ])(
    'answers a fixed message for an upstream %s %s',
    async (status, code, outStatus, outCode) => {
      run.mockResolvedValue({ ok: false, status, code, message: 'pq: relation x' });
      const response = await withNodeControl(request(), run);
      expect(response.status).toBe(outStatus);
      expect(await response.json()).toEqual({
        code: outCode,
        message: 'Could not reach node-control',
      });
    },
  );

  it('passes a 409 wrong-state message through', async () => {
    const message = 'delete is not allowed in your account';
    run.mockResolvedValue({ ok: false, status: 409, code: 'wrong-state', message });
    const response = await withNodeControl(request(), run);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ code: 'wrong-state', message });
  });

  it('sets Cache-Control private, no-store', async () => {
    const ok = await withNodeControl(request(), run);
    run.mockResolvedValue({ ok: false, status: 404, code: 'not-found', message: '' });
    const failed = await withNodeControl(request(), run);
    for (const response of [ok, failed]) {
      expect(response.headers.get('cache-control')).toBe('private, no-store');
    }
  });
});

describe('nodeIdParam', () => {
  it.each(['..%2Fadmin', '%2E%2E', '%', 'A', 'x', 'way-too-long-node-name-123'])(
    'rejects %s',
    (raw) => expect(nodeIdParam(raw)).toBeNull(),
  );
  it('accepts a node id', () => expect(nodeIdParam('acme-fleet')).toBe('acme-fleet'));
});
