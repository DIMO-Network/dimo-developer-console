/**
 * @jest-environment node
 */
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

import { GET } from '@/app/api/me/nodes/route';

const reply = (status: number, body: unknown) =>
  ({ ok: status < 400, status, json: async () => body }) as Response;
const fetchMock = jest.fn();
const REFUSED = reply(403, { code: 'not-allowed', message: 'no' });

describe('GET /api/me/nodes', () => {
  const originalFetch = global.fetch;
  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
    process.env.NODE_CONTROL_URL = 'https://nc.test';
    flags.NODES_ENABLED = true;
    jar.clear();
    jar.set('session-token', 'tok');
  });
  afterAll(() => {
    global.fetch = originalFetch;
    delete process.env.NODE_CONTROL_URL;
  });

  it('answers 404 when the flag is off and never calls node-control', async () => {
    flags.NODES_ENABLED = false;
    expect((await GET()).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('answers 401 without a session cookie', async () => {
    jar.clear();
    expect((await GET()).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks node-control's me/nodes with the session token as a bearer token", async () => {
    fetchMock.mockResolvedValue(reply(200, { allowed: true }));
    const response = await GET();
    expect(fetchMock).toHaveBeenCalledWith(
      'https://nc.test/v1/me/nodes',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer tok' }),
      }),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ allowed: true, hasNodes: false });
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  it.each([
    ['a running node', reply(200, [{ state: 'running' }, { state: 'retired' }]), true],
    // Their pages say what may still be in the owner's account.
    ['only retired nodes', reply(200, [{ state: 'retired' }]), true],
    ['no nodes', reply(200, []), false],
  ])(
    "on 403 not-allowed, lists the caller's nodes: %s",
    async (_name, list, hasNodes) => {
      fetchMock.mockResolvedValueOnce(REFUSED).mockResolvedValueOnce(list);
      const response = await GET();
      expect(fetchMock).toHaveBeenLastCalledWith(
        'https://nc.test/v1/nodes',
        expect.anything(),
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ allowed: false, hasNodes });
    },
  );

  // Not known is not a no: 502 makes the pages say so and ask again.
  it.each([
    ['fails', reply(500, {}), 502],
    ['is no list', reply(200, { code: 'odd' }), 502],
    ['finds the session over', reply(401, { code: 'unauthenticated' }), 401],
  ])('never says there are no nodes when the list %s', async (_name, list, status) => {
    fetchMock.mockResolvedValueOnce(REFUSED).mockResolvedValueOnce(list);
    expect((await GET()).status).toBe(status);
  });

  it('passes a 401 on', async () => {
    fetchMock.mockResolvedValue(reply(401, { code: 'unauthenticated' }));
    const response = await GET();
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ allowed: false, hasNodes: false });
  });

  it('answers 502 and allowed false when node-control is unreachable', async () => {
    fetchMock.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.1:443'));
    const response = await GET();
    expect(response.status).toBe(502);
    const body = await response.text();
    expect(JSON.parse(body)).toEqual({ allowed: false, hasNodes: false });
    expect(body).not.toContain('ECONNREFUSED');
  });

  it('never sends the active team header', async () => {
    jar.set('active_team', 'team-1');
    fetchMock.mockResolvedValue(reply(200, { allowed: true }));
    await GET();
    const headers = fetchMock.mock.calls[0][1].headers as Record<string, string>;
    expect(Object.keys(headers).map((name) => name.toLowerCase())).not.toContain(
      'x-team-id',
    );
  });
});
