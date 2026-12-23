import type { ConnectInfo, Node } from '@/types/node';
import { validateGcpProject } from '@/utils/nodeValidation';

// Links and commands the node pages hand the owner. A link that node-control
// sent is opened only after it is checked here: it carries a one-time token
// and leads to a page where the owner creates roles in their own account.

const parse = (url: string | undefined): URL | null => {
  if (!url) return null;
  try {
    return new URL(url);
  } catch {
    return null;
  }
};

const AWS_CONSOLE = 'console.aws.amazon.com';
// AWS's quick-create and stack-update pages.
const STACK_HASH_RE = /^#\/stacks\/(create\/review|update\/template)(\?|$)/;

export const safeAwsConsoleUrl = (url?: string): string | null => {
  const parsed = parse(url);
  return parsed?.protocol === 'https:' &&
    parsed.port === '' &&
    (parsed.hostname === AWS_CONSOLE || parsed.hostname.endsWith(`.${AWS_CONSOLE}`)) &&
    parsed.pathname.startsWith('/cloudformation/') &&
    STACK_HASH_RE.test(parsed.hash)
    ? url!
    : null;
};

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

export const cloudFormationStacksUrl = (region: string, stackName: string): string =>
  `https://${region}.console.aws.amazon.com/cloudformation/home?region=${region}#/stacks?filteringText=${encodeURIComponent(stackName)}`;

const CLOUD_SHELL_HOST = 'shell.cloud.google.com';
export const RUNNER_REPO_URL = 'https://github.com/DIMO-Network/dimo-node-runner';

/** Cloud Shell with the runner repository checked out at the version a node runs. */
export const cloudShellOpenUrl = (
  templateVersion: number | null | undefined,
): string | null =>
  Number.isInteger(templateVersion) && templateVersion! > 0
    ? `https://${CLOUD_SHELL_HOST}/cloudshell/editor?cloudshell_git_repo=${encodeURIComponent(RUNNER_REPO_URL)}&cloudshell_git_branch=runner-v${templateVersion}&show=terminal`
    : null;

export const safeCloudShellUrl = (url?: string): string | null => {
  const parsed = parse(url);
  return parsed?.protocol === 'https:' &&
    parsed.host === CLOUD_SHELL_HOST &&
    // One value each: a second one could be the one Cloud Shell reads.
    parsed.searchParams.getAll('cloudshell_git_repo').join() === RUNNER_REPO_URL &&
    /^runner-v[1-9][0-9]*$/.test(
      parsed.searchParams.getAll('cloudshell_git_branch').join(),
    )
    ? url!
    : null;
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

const says = (node: Node, start: string) => !!node.stateMessage?.startsWith(start);

/** A deploy waiting for the owner to update their runner first. */
export const heldForUpdate = (node: Node): boolean =>
  node.mode === 'byo' &&
  node.state === 'deploying' &&
  says(node, 'update your connection');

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
