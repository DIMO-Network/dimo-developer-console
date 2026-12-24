// node-control's console API for the harness: NODES by id, and the routes the
// console's server calls under /node-control/v1. Shapes follow
// src/types/node.ts. Two domains, never mixed: nodes on DIMO's cloud answer at
// dimonodes.net, and customers' records point at node-delegation.net.

const DAY = 86_400_000;
const at = (offsetMs) => new Date(Date.now() + offsetMs).toISOString();
const MINUTE = 60_000;

const RELEASE = { seq: 12, name: '2026.12.18', createdAt: '2026-12-18T00:00:00Z' };
const NEXT_RELEASE = { seq: 13, name: '2026.12.30', createdAt: '2026-12-30T00:00:00Z' };
const ACCOUNT = '441023871190';
const SERVICES = ['dq', 'din', 'dauth', 'vt', 'storage-node'];
const hostsAt = (domain, services = SERVICES) =>
  services.map((service) => ({ service, url: `https://${service}.${domain}` }));

// What node-control's DNS checks say of a record that isn't right.
const DNS_SAYS = {
  missing: { ownership: 'no TXT record' },
  mismatch: { traffic: 'points at edge.old-provider.example' },
  elsewhere: {
    ownership:
      'another node has proved this hostname since, and has it now: remove this node, and make a new one with another hostname. If the domain is yours, write to developer-support@dimo.org',
  },
  proxied: {
    traffic:
      'answers with addresses, not a CNAME: if its DNS is on Cloudflare, turn proxying off (DNS only)',
  },
  error: { certificate: 'lookup failed: 192.0.2.53:53: rcode RCodeServerFailure' },
};

const recordsFor = (id, hostname, statuses = {}) =>
  [
    ['ownership', 'TXT', `_dimo-verify.${hostname}`, 'dimo-verify=q7Xk2mPz9LwR4tNc'],
    ['traffic', 'CNAME', `*.${hostname}`, `edge.${id}.node-delegation.net`],
    [
      'certificate',
      'CNAME',
      `_acme-challenge.${hostname}`,
      `_acme-challenge.${id}.node-delegation.net`,
    ],
  ].map(([purpose, type, name, value]) => ({
    purpose,
    type,
    name,
    value,
    status:
      { proxied: 'mismatch', elsewhere: 'mismatch', error: 'missing' }[
        statuses[purpose]
      ] ??
      statuses[purpose] ??
      'found',
    checkedAt: at(-2 * MINUTE),
    message:
      DNS_SAYS[statuses[purpose]]?.[purpose] ??
      (statuses[purpose] === 'missing' ? 'no CNAME record' : undefined),
  }));

const CONNECTED = {
  state: 'connected',
  lastPollAt: at(-MINUTE),
  allowDestroy: null,
  paused: false,
};
const NOT_CONNECTED = { ...CONNECTED, state: 'not-connected', lastPollAt: null };

const common = (id) => ({
  id,
  state: 'running',
  region: 'us-east-2',
  release: RELEASE,
  availableRelease: null,
  channel: 'regular',
  maintenanceWindow: null,
  connection: CONNECTED,
  templateVersion: 2,
  lastHeartbeatAt: at(-MINUTE),
  certificateNotAfter: at(38 * DAY),
  createdAt: at(-20 * DAY),
  exportUntil: null,
  notifyEmail: 'ops@acme.com',
});

const byo = (id, { hostname = 'nodes.acme.com', ...over } = {}) => ({
  ...common(id),
  mode: 'byo',
  cloud: 'aws',
  hostname,
  hostnameState: 'active',
  hosts: hostsAt(hostname),
  records: recordsFor(id, hostname),
  aws: { accountId: ACCOUNT, stackName: `dimo-node-${id}` },
  ...over,
});

const KEY = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEHarnessKeyOnly0000000000000000000000==';
// As node-control writes it: the console shows nothing else.
const gcpCommand = (id) =>
  `deploy/gcp/bootstrap.sh -project 'acme-dimo-node' -id '${id}' -node-control-url 'https://node-control.dimo.xyz' -dns 'nodes.acme.com' -delegation-zone 'node-delegation.net' -region 'us-central1' -job-signing-key '${KEY}'`;

const byoGcp = (id, over = {}) => {
  const node = byo(id, {
    cloud: 'gcp',
    region: 'us-central1',
    gcp: {
      project: 'acme-dimo-node',
      bootstrapCommand: gcpCommand(id),
    },
    ...over,
  });
  delete node.aws;
  return node;
};

const managed = (id, over = {}) => ({
  ...common(id),
  mode: 'managed',
  cloud: 'aws',
  region: 'us-west-2',
  hostname: null,
  hostnameState: null,
  hosts: hostsAt(`${id}.dimonodes.net`, SERVICES.slice(0, 4)),
  records: [],
  ...over,
});

// Not running yet: nothing answers and nothing is released.
const FRESH = {
  release: null,
  hosts: [],
  lastHeartbeatAt: null,
  certificateNotAfter: null,
};
const CAPACITY = 'waiting for AWS capacity; this retries by itself';
const PAUSED = 'runner paused by the account owner';
const NEWER_RUNNER = 'update your connection: this job needs runner template v3';
const RUN_DIED = 'the executor ended without finishing: FAILED';
// Connected, and its runner never asked for anything.
const NEVER_ASKED = { ...CONNECTED, state: 'stale', lastPollAt: null };

export const NODES = Object.fromEntries(
  [
    byo('northwind', {
      hostname: 'nodes.northwind.io',
      availableRelease: NEXT_RELEASE,
      connection: { ...CONNECTED, allowDestroy: false },
      connectUrl: 'https://login.dimo.org/connect-node#code=7Qx2k9Fp41aZ&node=northwind',
    }),
    byo('acme-fleet', { ...FRESH, state: 'deploying' }),
    byo('acme-dns', { ...FRESH, state: 'deploying' }),
    byo('acme-second', { ...FRESH, state: 'deploying' }),
    byo('rec-pending', {
      ...FRESH,
      state: 'pending-records',
      hostnameState: 'pending',
      records: recordsFor('rec-pending', 'nodes.acme.com', { certificate: 'missing' }),
      connection: NOT_CONNECTED,
      aws: { accountId: null, stackName: 'dimo-node-rec-pending' },
    }),
    byo('conn-aws', {
      ...FRESH,
      state: 'pending-connect',
      connection: NOT_CONNECTED,
      aws: {
        accountId: null,
        expectedAccountId: ACCOUNT,
        stackName: 'dimo-node-conn-aws',
      },
    }),
    byoGcp('conn-gcp', {
      ...FRESH,
      state: 'pending-connect',
      connection: NOT_CONNECTED,
    }),
    byoGcp('changed-gcp', {
      ...FRESH,
      state: 'pending-connect',
      connection: NOT_CONNECTED,
    }),
    byoGcp('run-gcp', { connection: { ...CONNECTED, allowDestroy: true } }),
    // No connectUrl: node-control gave the hostname up.
    byo('moved-host', {
      hostnameState: 'moved',
      records: recordsFor('moved-host', 'nodes.acme.com', {
        ownership: 'missing',
        traffic: 'missing',
        certificate: 'mismatch',
      }),
    }),
    // One check so far, of the three that cost it its hostname.
    byo('losing-host', {
      connectUrl:
        'https://login.dimo.org/connect-node#code=7Qx2k9Fp41aZ&node=losing-host',
      records: recordsFor('losing-host', 'nodes.acme.com', { traffic: 'mismatch' }),
    }),
    byo('lost-host', {
      hostnameState: 'moved',
      records: recordsFor('lost-host', 'nodes.acme.com', { ownership: 'elsewhere' }),
    }),
    byoGcp('old-template', {
      state: 'needs-connection-update',
      availableRelease: NEXT_RELEASE,
    }),
    byo('old-stack', {
      state: 'needs-connection-update',
      availableRelease: NEXT_RELEASE,
      stateMessage: NEWER_RUNNER,
    }),
    // A job that waits for a runner update: the node stays as it is.
    byo('held-check', { state: 'failed', stateMessage: NEWER_RUNNER }),
    byoGcp('held-gcp', {
      state: 'failed',
      stateMessage: 'update your connection: DIMO changed its job-signing key',
    }),
    byo('held-gone', {
      state: 'failed',
      stateMessage: NEWER_RUNNER,
      connection: { ...CONNECTED, state: 'stale', lastPollAt: at(-60 * MINUTE) },
    }),
    byo('held-deploy', { ...FRESH, state: 'deploying', stateMessage: NEWER_RUNNER }),
    byo('quiet-aws', { ...FRESH, state: 'deploying', connection: NEVER_ASKED }),
    byoGcp('quiet-gcp', { ...FRESH, state: 'deploying', connection: NEVER_ASKED }),
    byo('acme-dns-gone', {
      ...FRESH,
      state: 'deploying',
      records: recordsFor('acme-dns-gone', 'nodes.acme.com', { certificate: 'missing' }),
    }),
    byo('state-gone', {
      state: 'failed',
      stateMessage: 'the delete stopped part way; delete it again to finish',
      connection: { ...CONNECTED, allowDestroy: true },
    }),
    byo('evil-link', {
      ...FRESH,
      state: 'pending-connect',
      connection: NOT_CONNECTED,
      aws: { accountId: null, stackName: 'dimo-node-evil-link' },
    }),
    byo('runs-down', { ...FRESH, state: 'deploying' }),
    byo('taken-host', {
      ...FRESH,
      state: 'pending-records',
      hostnameState: 'pending',
      connection: NOT_CONNECTED,
      aws: { accountId: null, stackName: 'dimo-node-taken-host' },
      stateMessage:
        'this hostname belongs to another node: retire that one, or make this node again with another hostname. If the domain is yours, write to developer-support@dimo.org',
    }),
    byo('paused-deploy', {
      ...FRESH,
      state: 'deploying',
      connection: { ...CONNECTED, paused: true },
      stateMessage: PAUSED,
    }),
    byo('late-delete'),
    byo('updating', { availableRelease: NEXT_RELEASE }),
    byo('update-waits', {
      connection: { ...CONNECTED, paused: true },
      stateMessage: PAUSED,
    }),
    byo('runs-unknown', { availableRelease: NEXT_RELEASE }),
    byo('new-key', { state: 'failed' }),
    byo('retried', { ...FRESH, state: 'failed' }),
    byo('moving-host', {
      hostnameState: 'moved',
      connectUrl:
        'https://login.dimo.org/connect-node#code=7Qx2k9Fp41aZ&node=moving-host',
      records: recordsFor('moving-host', 'nodes.acme.com', { ownership: 'missing' }),
    }),
    byo('checking', {
      state: 'failed',
      stateMessage: 'no report from the runner for 3h',
    }),
    byo('delete-queued', { state: 'destroying' }),
    byo('rec-wrong', {
      ...FRESH,
      state: 'pending-records',
      hostnameState: 'pending',
      records: recordsFor('rec-wrong', 'nodes.acme.com', {
        ownership: 'missing',
        traffic: 'proxied',
        certificate: 'error',
      }),
      connection: NOT_CONNECTED,
      aws: { accountId: null, stackName: 'dimo-node-rec-wrong' },
    }),
    byo('other-key', { stateMessage: 'connection changed: check the job-signing key' }),
    // Long names, for how they wrap.
    byo('northwind-logistics1', {
      hostname: 'nodes.fleet-operations.northwind-logistics.example',
      hostnameState: 'moved',
      records: recordsFor(
        'northwind-logistics1',
        'nodes.fleet-operations.northwind-logistics.example',
        { ownership: 'missing', traffic: 'missing', certificate: 'mismatch' },
      ),
    }),
    managed('demo-lab'),
    byo('broken', { state: 'failed' }),
    byo('gone', {
      state: 'disconnected',
      connection: { ...CONNECTED, state: 'disconnected', lastPollAt: at(-2 * DAY) },
    }),
    byo('stale-conn', {
      connection: { ...CONNECTED, state: 'stale', lastPollAt: at(-40 * MINUTE) },
    }),
    managed('wind-down', { state: 'destroying', exportUntil: at(30 * DAY) }),
    managed('export-window', {
      exportUntil: at(24 * DAY),
      availableRelease: NEXT_RELEASE,
    }),
    managed('vend-failed', {
      ...FRESH,
      state: 'failed',
      connection: NOT_CONNECTED,
      stateMessage: "DIMO could not create this node's AWS account",
    }),
    managed('vend-wait', {
      ...FRESH,
      state: 'pending-connect',
      connection: NOT_CONNECTED,
      stateMessage: CAPACITY,
    }),
    managed('cap-wait', { ...FRESH, state: 'deploying', stateMessage: CAPACITY }),
    byo('byo-no-codebuild', {
      ...FRESH,
      state: 'failed',
      stateMessage:
        'AWS is not letting this account run CodeBuild builds yet. Ask AWS to raise the CodeBuild concurrent-build quota, then retry.',
    }),
    byo('run-died', { ...FRESH, state: 'failed', stateMessage: RUN_DIED }),
    byoGcp('run-died-gcp', { ...FRESH, state: 'failed', stateMessage: RUN_DIED }),
    // The release its update went to isn't on offer any more.
    byo('release-stopped'),
    byo('failed-gone', {
      ...FRESH,
      state: 'failed',
      connection: { ...CONNECTED, state: 'disconnected', lastPollAt: at(-DAY) },
    }),
    byo('left', { state: 'retired', hostnameState: 'retired', notifyEmail: undefined }),
    managed('closing-wait', {
      state: 'destroying',
      exportUntil: at(-DAY),
      stateMessage: 'AWS allows closing this account on 2027-01-04',
    }),
    managed('managed-update', { state: 'needs-connection-update' }),
    byo('paused-aws', {
      connection: { ...CONNECTED, paused: true },
      stateMessage: PAUSED,
    }),
  ].map((node) => [node.id, node]),
);

const CREATE_STEPS = [
  'kube-cluster',
  'cloud-dependencies',
  'operators',
  'infra',
  'certificates',
  'apps',
];
// Four minutes a step, the last one now.
const stepEvents = (count, stepTotal) =>
  CREATE_STEPS.slice(0, count).map((step, index) => ({
    state: 'running',
    step,
    stepIndex: index + 1,
    stepTotal,
    time: at((index - count) * 4 * MINUTE),
  }));

const NO_BUILDS =
  'CodeBuild capacity in us-east-2: Cannot have more than 0 builds in queue for the account';

const FAILED_UPDATE = {
  command: 'upgrade',
  state: 'failed',
  queuedAt: at(-120 * MINUTE),
  message: 'timed out waiting for din to become ready',
};
const queued = (command) => ({
  command,
  state: 'queued',
  queuedAt: at(-10 * MINUTE),
  startedAt: null,
  endedAt: null,
});

const RUNS = {
  'acme-fleet': { state: 'running', events: stepEvents(6, 8) },
  'updating': {
    command: 'upgrade',
    state: 'running',
    events: ['snapshot', 'refresh', 'crds', 'apply'].map((step, index) => ({
      state: 'running',
      step,
      time: at((index - 4) * 2 * MINUTE),
    })),
  },
  'checking': { command: 'verify', state: 'running' },
  'retried': {
    command: 'upgrade',
    state: 'running',
    events: [{ state: 'running', step: 'snapshot', time: at(-MINUTE) }],
  },
  'update-waits': { command: 'upgrade', state: 'queued', startedAt: null },
  'delete-queued': {
    state: 'succeeded',
    events: [...stepEvents(6, 8), { state: 'succeeded', time: at(-MINUTE) }],
  },
  'late-delete': { command: 'destroy', state: 'failed', message: 'cancelled' },
  'acme-dns': {
    state: 'succeeded',
    events: [...stepEvents(2, 2), { state: 'succeeded', time: at(-MINUTE) }],
  },
  'acme-second': [
    queued('create'),
    {
      state: 'succeeded',
      events: [...stepEvents(2, 2), { state: 'succeeded', time: at(-MINUTE) }],
    },
  ],
  'acme-dns-gone': {
    state: 'succeeded',
    events: [...stepEvents(2, 2), { state: 'succeeded', time: at(-MINUTE) }],
  },
  'held-check': [queued('verify'), FAILED_UPDATE],
  'held-gcp': [queued('upgrade'), FAILED_UPDATE],
  'held-gone': [queued('verify'), FAILED_UPDATE],
  'held-deploy': queued('create'),
  'quiet-aws': queued('create'),
  'quiet-gcp': queued('create'),
  'state-gone': {
    command: 'destroy',
    state: 'failed',
    message: `choose Remove from DIMO on the node's page, then delete the node by hand in the AWS console, region us-east-2. Nobody can do it for you: its saved state is gone from s3://${ACCOUNT}-dimo-pulumi-state/. Nothing was deleted now. What to delete: cluster dsn-state-gone, network, other buckets, keys, secrets, roles`,
  },
  'northwind': { state: 'succeeded' },
  'broken': [
    {
      command: 'upgrade',
      state: 'failed',
      queuedAt: at(-60 * MINUTE),
      message: 'timed out waiting for din to become ready',
      events: [
        {
          state: 'failed',
          step: 'verify',
          message: 'timed out waiting for din to become ready',
          time: at(-40 * MINUTE),
        },
      ],
    },
    { command: 'destroy', state: 'refused', refusal: 'destroy-not-allowed' },
  ],
  'release-stopped': { ...FAILED_UPDATE, releaseSeq: NEXT_RELEASE.seq },
  'run-died': { state: 'failed', message: RUN_DIED },
  'run-died-gcp': { state: 'failed', message: RUN_DIED },
  'cap-wait': { state: 'failed', message: NO_BUILDS },
  'byo-no-codebuild': { state: 'failed', message: NO_BUILDS },
  'failed-gone': {
    state: 'failed',
    message: 'DNS01: _acme-challenge.nodes.acme.com not found',
    events: [
      ...stepEvents(5, 8),
      {
        state: 'failed',
        step: 'certificates',
        message: 'DNS01: _acme-challenge.nodes.acme.com not found',
        time: at(-MINUTE),
      },
    ],
  },
};
const RUN_LIST = Object.entries(RUNS).flatMap(([nodeId, nodeRuns]) =>
  [nodeRuns].flat().map((run) => [nodeId, run]),
);
const runs = RUN_LIST.map(([nodeId, run], index) => ({
  runId: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
  nodeId,
  command: 'create',
  releaseSeq: 12,
  queuedAt: at(-30 * MINUTE),
  startedAt: at(-29 * MINUTE),
  endedAt: run.state === 'running' ? null : at(-MINUTE),
  events: [],
  ...run,
}));

// The exact links the console takes (src/utils/nodeLinks.ts): anything else shows
// its refusal. evil-link has one.
const consoleUrl = ({ region }, page, params) =>
  `https://${region}.console.aws.amazon.com/cloudformation/home?region=${region}#/stacks/${page}?${new URLSearchParams(params)}`;
const templateUrl = ({ id, region }) =>
  id === 'evil-link'
    ? 'https://evil.s3.amazonaws.com/x.yaml'
    : `https://dimo-node-public-${region}.s3.${region}.amazonaws.com/runner/v3/runner.yaml`;
const quickCreate = (node) =>
  consoleUrl(node, 'create/review', {
    templateURL: templateUrl(node),
    stackName: `dimo-node-${node.id}`,
    param_NodeId: node.id,
    param_NodeControlUrl: 'https://node-control.dimo.xyz',
    param_EnrollmentToken: 'harness',
    param_JobSigningPublicKey: KEY,
    param_Region: node.region,
    param_AllowDestroy: 'false',
  });
const stackUpdate = (node) =>
  consoleUrl(node, 'update/template', {
    stackId: `dimo-node-${node.id}`,
    templateURL: templateUrl(node),
    param_JobSigningPublicKey: KEY,
  });
const cloudShell = (version) =>
  `https://shell.cloud.google.com/cloudshell/editor?cloudshell_git_repo=${encodeURIComponent('https://github.com/DIMO-Network/dimo-node-runner')}&cloudshell_git_branch=runner-v${version}&show=terminal`;

const connectFor = (node) => {
  if (node.cloud === 'gcp') {
    const update = node.state === 'needs-connection-update';
    return {
      gcpCloudShellURL: cloudShell(update ? 3 : 2),
      gcpCloudShellCommand: update
        ? node.gcp.bootstrapCommand
        : // One of them is not what node-control writes: the page must refuse it.
          `${node.gcp.bootstrapCommand} -enrollment-token 'harness'${node.id === 'changed-gcp' ? ' -allow-destroy' : ''}`,
    };
  }
  return node.state === 'pending-connect'
    ? { awsQuickCreateURL: quickCreate(node) }
    : {
        awsQuickCreateURL: quickCreate(node),
        awsStackUpdateURL: stackUpdate(node),
      };
};

const refuse = (mockStatus, code, message = '') => ({
  mockStatus,
  body: { code, message },
});
const withNode = (handler) => (m, url, req, body) => {
  const node = NODES[m[1]];
  return node ? handler(node, body) : refuse(404, 'not-found');
};
const accepted = (body = {}) => ({ mockStatus: 202, body });

const V1 = String.raw`^\/node-control\/v1`;
const route = (path) => new RegExp(`${V1}${path}$`);
const ID = String.raw`\/nodes\/([a-z0-9-]+)`;

// Rows of mock-server.mjs's route table. Nothing is stored: a write answers as
// node-control would and the fixtures stay as they are.
export const NODE_CONTROL_ROUTES = [
  ['GET', route(String.raw`\/me\/nodes`), () => ({ allowed: true })],
  ['GET', route(String.raw`\/nodes`), () => Object.values(NODES)],
  ['GET', route(ID), withNode((node) => node)],
  [
    'GET',
    route(String.raw`${ID}\/runs`),
    withNode((node) =>
      ['runs-down', 'runs-unknown'].includes(node.id)
        ? refuse(500, 'internal')
        : runs.filter(({ nodeId }) => nodeId === node.id),
    ),
  ],
  [
    'GET',
    route(String.raw`\/runs\/([0-9a-f-]+)`),
    (m) => runs.find(({ runId }) => runId === m[1]) ?? refuse(404, 'not-found'),
  ],
  [
    'POST',
    route(String.raw`\/nodes`),
    (m, url, req, body) =>
      ({
        'limit-test': refuse(409, 'limit-reached'),
        'month-test': refuse(
          409,
          'limit-reached',
          'node limit reached: one owner can make 5 managed node(s) in 30 days, deleted ones included. You can make the next one from 2027-01-04 on',
        ),
        'taken-test': {
          mockStatus: 400,
          body: {
            code: 'invalid',
            field: 'hostname',
            message:
              'hostname is used by another node. If the domain is yours, write to developer-support@dimo.org',
          },
        },
        // The answer to this one gets lost.
        'lost-test': refuse(500, 'internal'),
      })[body?.nodeId] ?? {
        mockStatus: 201,
        body: {
          nodeId: body?.nodeId,
          enrollmentToken: 'harness',
          records: body?.hostname ? recordsFor(body.nodeId, body.hostname) : [],
          connect:
            body?.mode === 'byo' && body.cloud === 'aws'
              ? {
                  awsQuickCreateURL: quickCreate({
                    id: body.nodeId,
                    region: body.region,
                  }),
                }
              : {},
        },
      },
  ],
  ['PATCH', route(ID), withNode((node, body) => ({ ...node, ...body }))],
  [
    'POST',
    route(String.raw`${ID}\/connect`),
    withNode((node) =>
      node.mode === 'managed'
        ? refuse(409, 'wrong-state')
        : { enrollmentToken: 'harness', connect: connectFor(node) },
    ),
  ],
  [
    'POST',
    route(String.raw`${ID}\/jobs`),
    withNode((node, body) =>
      node.id === 'stale-conn' && body?.command === 'destroy'
        ? refuse(409, 'wrong-state', 'delete is not allowed in your account')
        : node.id === 'new-key' && body?.command === 'destroy'
          ? refuse(
              409,
              'wrong-state',
              'update your connection: DIMO changed its job-signing key',
            )
          : accepted(),
    ),
  ],
  ['POST', route(String.raw`${ID}\/records\/check`), withNode(() => accepted())],
  ['POST', route(String.raw`${ID}\/retire`), withNode((node) => node)],
  ['POST', route(String.raw`${ID}\/connect-code`), withNode((node) => node)],
];
