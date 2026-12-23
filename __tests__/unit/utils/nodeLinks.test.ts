import {
  byoNode,
  connection,
  gcpNode,
  managedNode,
} from '@/app/nodes/__fixtures__/nodes';
import {
  cloudFormationStacksUrl,
  cloudShellOpenUrl,
  deleteStopped,
  gcpConsentCommand,
  gcpRemoveCommand,
  gcpResumeCommand,
  heldForUpdate,
  keyRotation,
  needsReconnect,
  pasteSigningKey,
  runnerPaused,
  safeAwsConsoleUrl,
  safeCloudShellUrl,
  stackUpdateSigningKey,
} from '@/utils/nodeLinks';

const HOME =
  'https://us-east-2.console.aws.amazon.com/cloudformation/home?region=us-east-2';
const CREATE = `${HOME}#/stacks/create/review?templateURL=https%3A%2F%2Fs3%2Ft.json&stackName=dimo-node-acme-fleet&param_NodeId=acme-fleet`;
const UPDATE = `${HOME}#/stacks/update/template?stackId=dimo-node-acme-fleet&templateURL=https%3A%2F%2Fs3%2Ft.json&param_JobSigningPublicKey=MCowBQYDK2VwAyEA%E2%80%A6`;

describe('safeAwsConsoleUrl', () => {
  it.each([CREATE, UPDATE, `${HOME}#/stacks/create/review`])('accepts %s', (url) =>
    expect(safeAwsConsoleUrl(url)).toBe(url),
  );
  it.each([
    undefined,
    '',
    'not a url',
    `${HOME}#/stacks/quickcreate?stackName=x`,
    `${HOME}#/stacks/create/reviewed`,
    'javascript:alert(1)',
    CREATE.replace('https:', 'http:'),
    'http://console.aws.amazon.com/cloudformation/',
    CREATE.replace('.amazon.com', '.amazon.com.evil.io'),
    CREATE.replace('.amazon.com', '.amazon.com:8443'),
    CREATE.replace('us-east-2.console.aws.amazon.com', 'evilconsole.aws.amazon.com'),
    CREATE.replace('us-east-2.console.aws.amazon.com', 'console.aws.amazon.com@evil.io'),
    'https://evil.io/?console.aws.amazon.com',
    CREATE.replace('/cloudformation/home', '/iam/'),
    HOME,
  ])('refuses %s', (url) => expect(safeAwsConsoleUrl(url)).toBeNull());
});

describe('the job-signing key', () => {
  it('is read from an update link only', () => {
    expect(stackUpdateSigningKey(UPDATE)).toBe('MCowBQYDK2VwAyEA…');
    expect(stackUpdateSigningKey(CREATE)).toBeNull();
    expect(stackUpdateSigningKey(`${HOME}#/stacks/update/template?stackId=x`)).toBeNull();
    expect(stackUpdateSigningKey(undefined)).toBeNull();
  });
  it("prefers node-control's field over the link", () => {
    expect(
      pasteSigningKey({ jobSigningPublicKey: 'K1,K2', awsStackUpdateURL: UPDATE }),
    ).toBe('K1,K2');
    expect(pasteSigningKey({ jobSigningPublicKey: '', awsStackUpdateURL: UPDATE })).toBe(
      'MCowBQYDK2VwAyEA…',
    );
    expect(pasteSigningKey({})).toBeNull();
    expect(pasteSigningKey(undefined)).toBeNull();
  });
});

it('cloudFormationStacksUrl filters by the stack', () => {
  expect(cloudFormationStacksUrl('us-east-2', 'dimo-node-acme-fleet')).toBe(
    'https://us-east-2.console.aws.amazon.com/cloudformation/home?region=us-east-2#/stacks?filteringText=dimo-node-acme-fleet',
  );
});

describe('Cloud Shell links', () => {
  const V3 =
    'https://shell.cloud.google.com/cloudshell/editor?cloudshell_git_repo=https%3A%2F%2Fgithub.com%2FDIMO-Network%2Fdimo-node-runner&cloudshell_git_branch=runner-v3&show=terminal';
  const repo = (url: string) =>
    V3.replace(
      encodeURIComponent('https://github.com/DIMO-Network/dimo-node-runner'),
      encodeURIComponent(url),
    );

  it('opens the runner repository at the version the node runs', () => {
    expect(cloudShellOpenUrl(3)).toBe(V3);
    expect(safeCloudShellUrl(cloudShellOpenUrl(3)!)).toBe(V3);
  });
  it.each([null, undefined, 0, -1, 1.5])('has no link for version %s', (version) =>
    expect(cloudShellOpenUrl(version)).toBeNull(),
  );
  it.each([
    undefined,
    repo('https://github.com/DIMO-Network/dimo-node'),
    repo('https://github.com/DIMO-Network/dimo-node-runner.git'),
    repo('https://github.com/DIMO-Network/dimo-node-runner-evil'),
    repo('https://github.com/evil/dimo-node-runner'),
    repo('http://github.com/DIMO-Network/dimo-node-runner'),
    `${V3}&cloudshell_git_repo=https://github.com/evil/x`,
    'https://shell.cloud.google.com/cloudshell/editor?cloudshell_git_branch=runner-v3',
    V3.replace('runner-v3', 'main'),
    V3.replace('runner-v3', 'runner-v0'),
    V3.replace('shell.cloud.google.com', 'shell.cloud.google.com.evil.io'),
    V3.replace('https://shell', 'http://shell'),
  ])('refuses %s', (url) => expect(safeCloudShellUrl(url)).toBeNull());
});

describe('Google Cloud commands', () => {
  const base = 'deploy/gcp/bootstrap.sh -project p -id n';
  const supportUntil = '2026-12-31T23:59:59Z';

  it.each([
    [{ allowDestroy: false, supportUntil: null }, base],
    [{ allowDestroy: true, supportUntil: null }, `${base} -allow-destroy`],
    [{ allowDestroy: false, supportUntil }, `${base} -support-until ${supportUntil}`],
    [
      { allowDestroy: true, supportUntil },
      `${base} -allow-destroy -support-until ${supportUntil}`,
    ],
  ])('%j', (consent, command) => {
    expect(gcpConsentCommand(base, consent)).toBe(command);
    expect(command).not.toMatch(/curl|\| bash/);
  });
  it('removes with -remove', () => {
    expect(gcpRemoveCommand(base)).toBe(`${base} -remove`);
  });
  it('resumes only a real project id', () => {
    expect(gcpResumeCommand('acme-dimo-node')).toBe(
      'deploy/gcp/bootstrap.sh -project acme-dimo-node -resume',
    );
    expect(gcpResumeCommand('bad project; rm')).toBeNull();
  });
});

describe('what a stateMessage means', () => {
  const NEWER = 'update your connection: this job needs runner template v3';
  const KEY = 'update your connection: DIMO changed its job-signing key';

  it('heldForUpdate: a deploying BYO node only', () => {
    const node = byoNode({ state: 'deploying', stateMessage: NEWER });
    expect(heldForUpdate(node)).toBe(true);
    expect(heldForUpdate({ ...node, stateMessage: undefined })).toBe(false);
    expect(heldForUpdate({ ...node, state: 'needs-connection-update' })).toBe(false);
    expect(heldForUpdate(managedNode({ state: 'deploying', stateMessage: NEWER }))).toBe(
      false,
    );
  });
  it('keyRotation', () => {
    expect(keyRotation(byoNode({ stateMessage: KEY }))).toBe(true);
    expect(keyRotation(byoNode({ stateMessage: NEWER }))).toBe(false);
    expect(keyRotation(byoNode())).toBe(false);
  });
  it('deleteStopped: a failed BYO node only', () => {
    const stateMessage = 'the delete stopped part way: some resources are left';
    expect(deleteStopped(byoNode({ state: 'failed', stateMessage }))).toBe(true);
    expect(deleteStopped(byoNode({ state: 'failed' }))).toBe(false);
    expect(deleteStopped(byoNode({ stateMessage }))).toBe(false);
    expect(deleteStopped(managedNode({ state: 'failed', stateMessage }))).toBe(false);
  });
  it.each([
    ['disconnected', 'disconnected', true],
    ['failed', 'stale', true],
    ['failed', 'disconnected', true],
    ['failed', 'connected', false],
    // No runner is bound, so there is none to reconnect.
    ['failed', 'not-connected', false],
    ['running', 'stale', false],
  ] as const)('needsReconnect: %s with a %s runner is %s', (state, runner, expected) => {
    const over = { state, connection: connection({ state: runner }) };
    expect(needsReconnect(byoNode(over))).toBe(expected);
    expect(needsReconnect(gcpNode(over))).toBe(expected);
    expect(needsReconnect(managedNode(over))).toBe(false);
  });
  it('runnerPaused: by the signal or the message, BYO only', () => {
    const paused = { connection: connection({ paused: true }) };
    const message = { stateMessage: 'runner paused by the account owner' };
    expect(runnerPaused(byoNode(paused))).toBe(true);
    expect(runnerPaused(byoNode(message))).toBe(true);
    expect(runnerPaused(byoNode())).toBe(false);
    expect(runnerPaused(managedNode({ ...paused, ...message }))).toBe(false);
  });
});
