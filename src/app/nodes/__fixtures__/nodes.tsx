import React, { type ReactElement } from 'react';
import omit from 'lodash/omit';
import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { DnsRecord, Node, NodeHost, Run, RunWithEvents } from '@/types/node';

// Shared by the nodes page tests (not a test itself).

export const NO_PRICE = /\$|USD|per month|\/mo|billed/i;

const SERVICES = ['dq', 'din', 'dauth', 'vt', 'storage-node'];
const hosts = (domain: string): NodeHost[] =>
  SERVICES.map((service) => ({ service, url: `https://${service}.${domain}` }));

export const records = (
  id = 'acme-fleet',
  hostname = 'nodes.acme.com',
  certificate: DnsRecord['status'] = 'found',
): DnsRecord[] => {
  const checkedAt = '2026-12-18T14:02:00Z';
  return [
    {
      purpose: 'ownership',
      type: 'TXT',
      name: `_dimo-verify.${hostname}`,
      value: 'dimo-verify=q7Xk2mPz9LwR4tNc',
      status: 'found',
      checkedAt,
    },
    {
      purpose: 'traffic',
      type: 'CNAME',
      name: `*.${hostname}`,
      value: `edge.${id}.node-delegation.net`,
      status: 'found',
      checkedAt,
    },
    {
      purpose: 'certificate',
      type: 'CNAME',
      name: `_acme-challenge.${hostname}`,
      value: `_acme-challenge.${id}.node-delegation.net`,
      status: certificate,
      checkedAt,
    },
  ];
};

export const byoNode = (over: Partial<Node> = {}): Node => ({
  id: 'acme-fleet',
  state: 'running',
  mode: 'byo',
  cloud: 'aws',
  region: 'us-east-2',
  hostname: 'nodes.acme.com',
  hostnameState: 'active',
  hosts: hosts('nodes.acme.com'),
  records: records(),
  release: { seq: 12, name: '2026.12.18', createdAt: '2026-12-18T00:00:00Z' },
  availableRelease: null,
  channel: 'regular',
  maintenanceWindow: null,
  connection: {
    state: 'connected',
    lastPollAt: '2026-12-18T14:02:00Z',
    allowDestroy: null,
    paused: false,
  },
  templateVersion: 2,
  lastHeartbeatAt: '2026-12-18T14:02:00Z',
  certificateNotAfter: '2027-01-27T12:00:00Z',
  createdAt: '2026-12-01T00:00:00Z',
  exportUntil: null,
  notifyEmail: 'ops@acme.com',
  aws: { accountId: '441023871190', stackName: 'dimo-node-acme-fleet' },
  ...over,
});

const CONSOLE = (region: string) =>
  `https://${region}.console.aws.amazon.com/cloudformation/home?region=${region}`;
const query = (params: Record<string, string>) => new URLSearchParams(params).toString();
export const templateUrl = (region: string, bucket = 'dimo-node-public', version = 2) =>
  `https://${bucket}-${region}.s3.${region}.amazonaws.com/runner/v${version}/runner.yaml`;

/** node-control's quick-create link, as its contract has it. */
export const createStackUrl = (
  { id, region }: Pick<Node, 'id' | 'region'>,
  over: Record<string, string> = {},
): string =>
  `${CONSOLE(region)}#/stacks/create/review?${query({
    templateURL: templateUrl(region),
    stackName: `dimo-node-${id}`,
    param_NodeId: id,
    param_EnrollmentToken: 'tok-SECRET_1',
    param_NodeControlUrl: 'https://node-control.dimo.xyz',
    param_JobSigningPublicKey: 'MFkwEwYH+/A==,MFkwEwYH+/B==',
    param_Hostname: 'nodes.acme.com',
    param_DelegationZone: 'node-delegation.net',
    param_Region: region,
    param_ACMEStaging: 'false',
    param_AllowDestroy: 'false',
    param_SupportAccessUntil: '',
    param_BoundaryExists: 'false',
    ...over,
  })}`;

/** Its link to update that stack. */
export const updateStackUrl = (
  { id, region }: Pick<Node, 'id' | 'region'>,
  over: Record<string, string> = {},
): string =>
  `${CONSOLE(region)}#/stacks/update/template?${query({
    stackId: `dimo-node-${id}`,
    templateURL: templateUrl(region),
    param_JobSigningPublicKey: 'K3',
    param_BoundaryExists: 'false',
    ...over,
  })}`;

/**
 * Matches the innermost element with this text, which an address is split
 * inside of: it wraps at its dots.
 */
export const whole =
  (text: string | RegExp) =>
  (_: string, element: Element | null): boolean => {
    const matches = ({ textContent }: Element) =>
      typeof text === 'string' ? textContent === text : text.test(textContent ?? '');
    return !!element && matches(element) && ![...element.children].some(matches);
  };

// Exactly what node-control's connect.GCPBootstrapCommand writes.
export const GCP_BASE =
  "deploy/gcp/bootstrap.sh -project 'acme-dimo-node' -id 'acme-fleet'" +
  " -node-control-url 'https://node-control.dimo.xyz' -dns 'nodes.acme.com'" +
  " -delegation-zone 'node-delegation.net' -region 'us-central1'" +
  " -job-signing-key 'MFkwEwYH+/A==,MFkwEwYH+/B=='";

export const gcpNode = (over: Partial<Node> = {}): Node => {
  const node = byoNode({
    cloud: 'gcp',
    region: 'us-central1',
    gcp: { project: 'acme-dimo-node', bootstrapCommand: GCP_BASE },
  });
  return { ...omit(node, 'aws'), ...over };
};

export const managedNode = (over: Partial<Node> = {}): Node => {
  const node = byoNode({
    id: 'demo-lab',
    mode: 'managed',
    region: 'us-west-2',
    hostname: null,
    hostnameState: null,
    records: [],
    hosts: hosts('demo-lab.dimonodes.net'),
  });
  return { ...omit(node, 'aws'), ...over };
};

export const connection = (
  over: Partial<Node['connection']> = {},
): Node['connection'] => ({
  ...byoNode().connection,
  ...over,
});

export const RUN_ID = '0b6f1c1e-7f0f-4a55-9d9b-0f0f5a1c2d3e';

export const run = (over: Partial<RunWithEvents> = {}): RunWithEvents => ({
  runId: RUN_ID,
  nodeId: 'acme-fleet',
  command: 'create',
  state: 'running',
  releaseSeq: 12,
  queuedAt: '2026-12-18T13:20:00Z',
  startedAt: '2026-12-18T13:21:00Z',
  endedAt: null,
  events: [],
  ...over,
});

type Reply = unknown | ((init?: RequestInit) => unknown);

/** A failed answer from a console route. */
export const refusal = (status: number, code: string, extra: object = {}) => ({
  __status: status,
  code,
  message: '',
  ...extra,
});

/**
 * Answers the console's own node routes. Keys are "METHOD path"; a value may be
 * a function, and refusal() makes it an error. Anything else is a 404.
 */
export const mockApi = (routes: Record<string, Reply>) => {
  const fetchMock = jest.fn(async (path: string, init?: RequestInit) => {
    const route = routes[`${init?.method ?? 'GET'} ${path}`];
    const body = typeof route === 'function' ? route(init) : route;
    const { __status: status = body === undefined ? 404 : 200, ...rest } = (
      body && typeof body === 'object' && !Array.isArray(body) ? body : {}
    ) as { __status?: number };
    return {
      ok: status < 400,
      status,
      json: async () =>
        body === undefined ? { code: 'not-found' } : status < 400 ? body : rest,
    } as Response;
  });
  global.fetch = fetchMock as unknown as typeof fetch;
  return {
    fetchMock,
    /** The bodies sent to one route, in order. */
    sent: (route: string) =>
      fetchMock.mock.calls
        .filter(([path, init]) => `${init?.method ?? 'GET'} ${path}` === route)
        .map(([, init]) => (init?.body ? JSON.parse(init.body as string) : undefined)),
    /** Every write, as "METHOD path". */
    writes: () =>
      fetchMock.mock.calls
        .filter(([, init]) => init?.method)
        .map(([path, init]) => `${init!.method} ${path}`),
  };
};

/** The node's own reads: itself, its runs, and each run with its events. */
export const nodeRoutes = (node: Node, runs: RunWithEvents[] = []) => ({
  [`GET /api/nodes/${node.id}`]: node,
  [`GET /api/nodes/${node.id}/runs`]: runs.map((r): Run => omit(r, 'events')),
  ...Object.fromEntries(
    runs.map((r) => [`GET /api/nodes/${node.id}/runs/${r.runId}`, r]),
  ),
});

export const renderWithQuery = (ui: ReactElement) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrap = (element: ReactElement) => (
    <QueryClientProvider client={client}>{element}</QueryClientProvider>
  );
  const view = render(wrap(ui));
  return { ...view, client, rerender: (next: ReactElement) => view.rerender(wrap(next)) };
};
