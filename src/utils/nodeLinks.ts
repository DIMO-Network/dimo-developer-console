import type { ConnectInfo, Node } from '@/types/node';
import {
  isDomainName,
  NODE_ID_RE,
  NODE_REGIONS,
  validateGcpProject,
} from '@/utils/nodeValidation';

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

// What the setup command has that only node-control knows. The rest of it is
// this node's, or this console's.
const GCP_SENT =
  / -delegation-zone '([a-z0-9.-]{1,253})' -region '[a-z0-9-]+' -job-signing-key '([A-Za-z0-9+/=,]{1,2000})'( -acme-staging)?(?: -enrollment-token '([A-Za-z0-9._~-]{1,512})')?$/;
const SUPPORT_UNTIL = /^\d{4}-\d{2}-\d{2}T23:59:59Z$/;

type GcpNode = Pick<Node, 'id' | 'region' | 'hostname' | 'gcp'>;

/** The script on this node's project and region; null when either isn't one. */
const gcpTarget = ({ region, gcp }: GcpNode) =>
  gcp && validateGcpProject(gcp.project) === null && NODE_REGIONS.gcp.includes(region)
    ? { project: gcp.project, region }
    : null;

/**
 * The setup command for a node on Google Cloud, or null. The owner pastes it
 * into a shell signed in as their project's owner, so it isn't node-control's
 * text that they get: it is built here, from the node and this console's own
 * node-control address, and node-control's command has to be the very same. That
 * leaves no room for another flag, a second one, or anything a shell acts on.
 *
 * The consents are only ever the owner's own choice on the page: node-control's
 * command has none. The script turns off what is left out, so both go in here.
 */
export const safeGcpCommand = (
  sent: string | undefined,
  node: GcpNode,
  nodeControlUrl: string,
  { allowDestroy, supportUntil }: GcpConsentState,
  // Only the answer to a click on "connect" may carry a token.
  mayHaveToken = false,
): string | null => {
  const target = gcpTarget(node);
  const { id, hostname } = node;
  const values = GCP_SENT.exec(sent ?? '');
  if (!target || !values || !NODE_ID_RE.test(id)) return null;
  if (!hostname || !isDomainName(hostname)) return null;
  if (!/^https:\/\/[a-z0-9.-]+$/.test(nodeControlUrl)) return null;
  if (supportUntil && !SUPPORT_UNTIL.test(supportUntil)) return null;

  const [, zone, keys, staging = '', token] = values;
  if (!isDomainName(zone) || !isSigningKeys(keys, node)) return null;
  if (token && !mayHaveToken) return null;
  const command =
    `deploy/gcp/bootstrap.sh -project '${target.project}' -id '${id}'` +
    ` -node-control-url '${nodeControlUrl}' -dns '${hostname}'` +
    ` -delegation-zone '${zone}' -region '${target.region}'` +
    ` -job-signing-key '${keys}'${staging}` +
    (token ? ` -enrollment-token '${token}'` : '');
  if (sent !== command) return null;
  return (
    command +
    (allowDestroy ? ' -allow-destroy' : '') +
    (supportUntil ? ` -support-until ${supportUntil}` : '')
  );
};

/** Disconnects the project, or resumes its runner. Nothing in it is node-control's text. */
export const gcpRunnerCommand = (
  node: GcpNode,
  action: 'remove' | 'pause' | 'resume',
): string | null => {
  const target = gcpTarget(node);
  return (
    target &&
    `deploy/gcp/bootstrap.sh -project ${target.project} -region ${target.region} -${action}`
  );
};

/** The end of a day the owner picked, as the consents take it. */
export const endOfDayUtc = (date: string): string => `${date}T23:59:59Z`;

// What node-control says about a node only in its stateMessage. Its words are
// fixed for each of these.

/** How node-control starts a message about a runner that has to be updated. */
export const MSG_UPDATE = 'update your connection';

const says = (node: Node, start: string) => !!node.stateMessage?.startsWith(start);

/**
 * A deploy, or a job of a failed node, waiting for the owner to update their
 * runner first. A running node gets a state of its own for it.
 */
export const heldForUpdate = (node: Node): boolean =>
  node.mode === 'byo' &&
  (node.state === 'deploying' || node.state === 'failed') &&
  says(node, MSG_UPDATE);

/** Its records are found, but the hostname is another node's. */
export const hostnameTaken = (node: Node): boolean =>
  node.state === 'pending-records' && says(node, 'this hostname belongs to another node');

/**
 * It lost its hostname, and another node has proved it since: no record brings it
 * back while that one has it. node-control says so in the ownership record.
 */
export const hostnameElsewhere = ({ records }: Node): boolean =>
  records.some(
    ({ purpose, message }) =>
      purpose === 'ownership' &&
      !!message?.startsWith('another node has proved this hostname since'),
  );

/** Its first deploy never finished: node-control lists the addresses from then on. */
export const neverDeployed = (node: Node): boolean => !node.hosts.length;

/**
 * Its traffic record leads somewhere else, and the third such check in a row,
 * one an hour, costs it the hostname. Addresses instead of the name count only
 * without the ownership record: a proxy still leads here. A lookup that failed
 * says nothing.
 */
export const losingHostname = ({ records, connectUrl, hostnameState }: Node): boolean => {
  if (!connectUrl || hostnameState === 'moved') return false;
  const says = (purpose: string) =>
    records.find((record) => record.purpose === purpose)?.message ?? '';
  const traffic = says('traffic');
  return (
    /^(points at |no CNAME record$)/.test(traffic) ||
    (traffic.startsWith('answers with addresses') &&
      /^(no TXT record|the TXT record has another value)$/.test(says('ownership')))
  );
};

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
