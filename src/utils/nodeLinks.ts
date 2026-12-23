import type { ConnectInfo, Node } from '@/types/node';
import { NODE_REGIONS, validateGcpProject } from '@/utils/nodeValidation';

// Links and commands the node pages hand the owner. A link that node-control
// sent is opened only after it is checked here: it carries a one-time token
// and leads to a page where the owner creates roles in their own account. The
// checks take the contract's exact form and nothing else, so an answer that was
// tampered with can't send the owner to another template or another shell.

const parse = (url: string | undefined): URL | null => {
  if (!url) return null;
  try {
    return new URL(url);
  } catch {
    return null;
  }
};

/** The https address a link may open, or null: node-control names a node's hosts. */
export const safeHttpsUrl = (url: string): string | null =>
  parse(url)?.protocol === 'https:' ? url : null;

const TEMPLATE_BUCKET = 'dimo-node-public';

type SetupNode = Pick<Node, 'id' | 'region'>;
type ParamCheck = (value: string, node: SetupNode) => boolean;

const matches =
  (re: RegExp): ParamCheck =>
  (value) =>
    re.test(value);
const isBoolean = matches(/^(true|false)$/);
const isDomain = matches(/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/);
const isSigningKeys = matches(/^[A-Za-z0-9+/]+={0,2}(,[A-Za-z0-9+/]+={0,2})*$/);

// The stack parameters each link may fill in, with what the runner's template
// takes for them. A link never grants DIMO a consent: only the owner does that.
const CREATE_PARAMS: Record<string, ParamCheck> = {
  NodeId: (value, { id }) => value === id,
  EnrollmentToken: matches(/^[A-Za-z0-9._~-]+$/),
  NodeControlUrl: matches(/^https:\/\/[a-z0-9.-]+$/),
  JobSigningPublicKey: isSigningKeys,
  Hostname: isDomain,
  DelegationZone: isDomain,
  Region: (value, { region }) => value === region,
  // Who gets into the cluster is the owner's to say, on AWS's page.
  AdminPrincipalArn: (value) => value === '',
  ACMEStaging: isBoolean,
  AllowDestroy: (value) => value === 'false',
  SupportAccessUntil: (value) => value === '',
  BoundaryExists: isBoolean,
};
const UPDATE_PARAMS: Record<string, ParamCheck> = {
  JobSigningPublicKey: isSigningKeys,
  BoundaryExists: isBoolean,
};

const SETUP_PAGES = {
  // AWS's quick-create page.
  create: { path: '#/stacks/create/review', stack: 'stackName', params: CREATE_PARAMS },
  update: { path: '#/stacks/update/template', stack: 'stackId', params: UPDATE_PARAMS },
};

// What Go's url.QueryEscape leaves in a query. Anything else could mean one
// thing here and another in AWS's console.
const ESCAPED_QUERY = /^[\w.~%+&=-]+$/;

const isTemplate = (url: string, region: string, buckets: string[]): boolean =>
  buckets.some((bucket) => {
    const base = `https://${bucket}-${region}.s3.${region}.amazonaws.com/runner/v`;
    return (
      url.startsWith(base) && /^[1-9]\d{0,8}\/runner\.yaml$/.test(url.slice(base.length))
    );
  });

/**
 * node-control's link to create or update this node's stack, or null when it is
 * anything but that. testBucket: see NodeLinkSettings.
 */
export const safeAwsConsoleUrl = (
  url: string | undefined,
  page: keyof typeof SETUP_PAGES,
  node: SetupNode,
  testBucket: string | null = null,
): string | null => {
  const { region } = node;
  if (!url || !NODE_REGIONS.aws.includes(region)) return null;
  const { path, stack, params } = SETUP_PAGES[page];
  const base = `https://${region}.console.aws.amazon.com/cloudformation/home?region=${region}${path}?`;
  const query = url.slice(base.length);
  if (!url.startsWith(base) || !ESCAPED_QUERY.test(query)) return null;

  const pairs = [...new URLSearchParams(query)];
  const values = new Map(pairs);
  // One value each: a second one could be the one AWS reads.
  if (values.size !== pairs.length) return null;

  const buckets = testBucket ? [TEMPLATE_BUCKET, testBucket] : [TEMPLATE_BUCKET];
  if (!isTemplate(values.get('templateURL') ?? '', region, buckets)) return null;
  if (values.get(stack) !== `dimo-node-${node.id}`) return null;
  values.delete('templateURL');
  values.delete(stack);
  const allowed = [...values].every(([key, value]) => {
    const name = key.startsWith('param_') ? key.slice('param_'.length) : '';
    return Object.hasOwn(params, name) && params[name](value, node);
  });
  return allowed ? url : null;
};

const hashParams = (url: string): URLSearchParams =>
  new URLSearchParams(url.slice(url.indexOf('?', url.indexOf('#')) + 1));

/** Where a checked link says the runner asks for its jobs; null when it leaves that to the template. */
export const linkedNodeControl = (safeUrl: string): string | null =>
  hashParams(safeUrl).get('param_NodeControlUrl');

/** How the template's address begins on AWS's page, for the owner to compare. Of a checked link. */
export const templateStart = (safeUrl: string): string =>
  /^.*?\/runner\//.exec(hashParams(safeUrl).get('templateURL') ?? '')?.[0] ?? '';

const UPDATE_HASH = '#/stacks/update/template?';

/** The job-signing key a stack-update link would fill in. */
export const stackUpdateSigningKey = (url?: string): string | null => {
  const hash = parse(url)?.hash;
  if (!hash?.startsWith(UPDATE_HASH)) return null;
  return (
    new URLSearchParams(hash.slice(UPDATE_HASH.length)).get(
      'param_JobSigningPublicKey',
    ) || null
  );
};

/**
 * The key to paste when CloudFormation doesn't fill it in: AWS documents no
 * parameters on the update page.
 */
export const pasteSigningKey = (connect?: ConnectInfo): string | null =>
  connect?.jobSigningPublicKey || stackUpdateSigningKey(connect?.awsStackUpdateURL);

const AWS_REGION_RE = /^[a-z]{2}(-[a-z]+)+-\d$/;

/** The owner's stack in CloudFormation, or null for something that is no region. */
export const cloudFormationStacksUrl = (
  region: string,
  stackName: string,
): string | null =>
  AWS_REGION_RE.test(region)
    ? `https://${region}.console.aws.amazon.com/cloudformation/home?region=${region}#/stacks?filteringText=${encodeURIComponent(stackName)}`
    : null;

const CLOUD_SHELL_HOST = 'shell.cloud.google.com';
export const RUNNER_REPO_URL = 'https://github.com/DIMO-Network/dimo-node-runner';

/** Cloud Shell with the runner repository checked out at the version a node runs. */
export const cloudShellOpenUrl = (
  templateVersion: number | null | undefined,
): string | null =>
  Number.isInteger(templateVersion) && templateVersion! > 0
    ? `https://${CLOUD_SHELL_HOST}/cloudshell/editor?cloudshell_git_repo=${encodeURIComponent(RUNNER_REPO_URL)}&cloudshell_git_branch=runner-v${templateVersion}&show=terminal`
    : null;

/** node-control's Cloud Shell link: exactly the one above, or null. */
export const safeCloudShellUrl = (url?: string): string | null => {
  const version = /&cloudshell_git_branch=runner-v([1-9]\d{0,8})&/.exec(url ?? '')?.[1];
  return version && url === cloudShellOpenUrl(Number(version)) ? url : null;
};

export interface GcpConsentState {
  allowDestroy: boolean;
  supportUntil: string | null;
}

/**
 * node-control's bootstrap command with the owner's consents. The script
 * applies exactly the flags it gets and turns off what is left out, so every
 * bootstrap command shown is built here from the whole state.
 */
export const gcpConsentCommand = (
  base: string,
  { allowDestroy, supportUntil }: GcpConsentState,
): string =>
  [
    base,
    ...(allowDestroy ? ['-allow-destroy'] : []),
    ...(supportUntil ? [`-support-until ${supportUntil}`] : []),
  ].join(' ');

export const gcpRemoveCommand = (base: string): string => `${base} -remove`;

export const gcpResumeCommand = (project: string): string | null =>
  validateGcpProject(project) === null
    ? `deploy/gcp/bootstrap.sh -project ${project} -resume`
    : null;

/** The end of a day the owner picked, as the consents take it. */
export const endOfDayUtc = (date: string): string => `${date}T23:59:59Z`;

// What node-control says about a node only in its stateMessage. Its words are
// fixed for each of these.

/** How node-control starts a message about a runner that has to be updated. */
export const MSG_UPDATE = 'update your connection';

const says = (node: Node, start: string) => !!node.stateMessage?.startsWith(start);

/** A deploy waiting for the owner to update their runner first. */
export const heldForUpdate = (node: Node): boolean =>
  node.mode === 'byo' && node.state === 'deploying' && says(node, MSG_UPDATE);

/** Its records are found, but the hostname is another node's. */
export const hostnameTaken = (node: Node): boolean =>
  node.state === 'pending-records' && says(node, 'this hostname belongs to another node');

/** The update is for a new job-signing key, not a newer runner. */
export const keyRotation = (node: Node): boolean =>
  !!node.stateMessage?.includes('job-signing key');

/** A delete that failed half way: the node may be partly gone. */
export const deleteStopped = (node: Node): boolean =>
  node.mode === 'byo' &&
  node.state === 'failed' &&
  says(node, 'the delete stopped part way');

/** The runner this node is bound to is gone, and only the owner can bring it back. */
export const needsReconnect = (node: Node): boolean =>
  node.mode === 'byo' &&
  (node.state === 'disconnected' ||
    (node.state === 'failed' &&
      (node.connection.state === 'stale' || node.connection.state === 'disconnected')));

/** The owner paused the runner, usually to run nodectl themselves. */
export const runnerPaused = (node: Node): boolean =>
  node.mode === 'byo' &&
  (node.connection.paused || node.stateMessage === 'runner paused by the account owner');
