import type { Node, RunCommand } from '@/types/node';
import { refusalKey } from '@/utils/nodeErrors';
import { MSG_UPDATE } from '@/utils/nodeLinks';

// node-control's own words about a node, its DNS records or a run, which it sends
// in English. Read from its lifecycle, managed, dnscheck and view packages.
// nodeMessages.test.tsx renders every stateMessage, RecordsStep.test.tsx what the
// DNS checks say.

export interface Copy {
  key: string;
  values?: Record<string, string>;
  // A day to show as a date.
  date?: string;
  // More to say after it.
  then?: Copy | string;
}

export interface About extends Partial<
  Pick<Node, 'id' | 'mode' | 'cloud' | 'region' | 'gcp'>
> {
  // Of the run the message is about.
  command?: RunCommand;
}

type Say = (match: RegExpExecArray, about: About) => Copy;

/** How a node says that its runner refused a job; the run says it better. */
export const REFUSED = 'runner refused the job: ';
const NOT_RUN = 'destroy did not run: ';

const MESSAGES: [RegExp, Say][] = [
  // Its runner: out of date, with another key, paused, or gone.
  [
    new RegExp(`^${MSG_UPDATE}`),
    (_, { mode }) =>
      mode === 'managed'
        ? { key: 'detail.managedUpdating' }
        : { key: 'stateMessage.update' },
  ],
  [
    /^connection changed: check the job-signing key/,
    (_, { mode }) =>
      mode === 'managed'
        ? { key: 'detail.managedUpdating' }
        : { key: 'stateMessage.signingKey' },
  ],
  [/^runner paused by the account owner/, () => ({ key: 'paused.title' })],
  [/^your runner stopped checking in/, () => ({ key: 'stateMessage.runnerGone' })],
  [
    /^the runner in this node's account stopped/,
    () => ({ key: 'stateMessage.managedRunnerGone' }),
  ],
  [
    /^DIMO is checking the release this node needs/,
    () => ({ key: 'stateMessage.releaseHalted' }),
  ],
  // Its hostname and its zone.
  [
    /^this hostname belongs to another node/,
    () => ({ key: 'stateMessage.hostnameTaken' }),
  ],
  [
    /^reported name servers do not serve (\S+)/,
    ([, zone]) => ({ key: 'stateMessage.nameServers', values: { zone } }),
  ],
  // Its DNS records.
  [/^no TXT record$/, () => ({ key: 'records.message.noTxt' })],
  [/^no CNAME record$/, () => ({ key: 'records.message.noCname' })],
  [/^the TXT record has another value$/, () => ({ key: 'records.message.otherTxt' })],
  [
    /^points at (.+)/,
    ([, target]) => ({ key: 'records.message.pointsAt', values: { target } }),
  ],
  [
    /^another node has proved this hostname since/,
    () => ({ key: 'records.message.elsewhere' }),
  ],
  [/^answers with addresses, not a CNAME/, () => ({ key: 'records.message.proxied' })],
  [
    /^answers with addresses in place of the CNAME/,
    () => ({ key: 'records.message.addressesNoCname' }),
  ],
  [
    /^lookup failed: (.+)/s,
    ([, why]) => ({ key: 'records.message.lookupFailed', then: why }),
  ],
  // AWS's limits.
  [/^waiting for AWS capacity/, () => ({ key: 'stateMessage.capacity' })],
  [/^AWS has not raised this account's/, () => ({ key: 'stateMessage.capacityGivenUp' })],
  [
    /^AWS is not letting this account run CodeBuild/,
    () => ({ key: 'stateMessage.noBuilds' }),
  ],
  // An account of DIMO's.
  [/^Creating an AWS account/, () => ({ key: 'stateMessage.creating' })],
  [/^Waiting for AWS account capacity/, () => ({ key: 'stateMessage.accountCapacity' })],
  [/^Waiting for AWS account closure/, () => ({ key: 'stateMessage.closureCapacity' })],
  [
    /^AWS allows closing this account on (\d{4}-\d{2}-\d{2})/,
    ([, date]) => ({ key: 'stateMessage.closing', date }),
  ],
  [/^Removing this node$/, () => ({ key: 'stateMessage.removing' })],
  [
    /^DIMO could not create this node's AWS account/,
    () => ({ key: 'stateMessage.noAccount' }),
  ],
  [/^DIMO could not install the runner/, () => ({ key: 'stateMessage.noRunner' })],
  [
    /^Removing this node's resources failed/,
    () => ({ key: 'stateMessage.removeFailed' }),
  ],
  [/^DIMO could not close this node's/, () => ({ key: 'stateMessage.closeFailed' })],
  // A delete.
  [/^the delete stopped part way/, () => ({ key: 'failed.deleteStopped' })],
  [/^the delete was cancelled/, () => ({ key: 'stateMessage.deleteCancelled' })],
  [
    new RegExp(`^${NOT_RUN}(.+)`, 's'),
    ([, why], about) => ({
      key: 'stateMessage.deleteNotRun',
      then: copyOf(why, about) ?? copyOf(REFUSED + why, about) ?? why,
    }),
  ],
  // A run in an account of DIMO's: what it said is for DIMO.
  [
    /^the run failed in the account that DIMO runs/,
    () => ({ key: 'stateMessage.managedRunFailed' }),
  ],
  // A run that ended without a word, or with none of its own.
  [
    /^(?:the runner did not start .* |not started )within (\d+) minutes/,
    ([, minutes]) => ({ key: 'stateMessage.notStarted', values: { minutes } }),
  ],
  // Its runner says so of a run that was stopped, ran out of time or never got its image.
  [
    /^the executor ended without finishing/,
    (_, { id, mode, cloud, region, gcp }) => {
      if (mode === 'managed') return { key: 'stateMessage.managedRunFailed' };
      if (!id || !region) return { key: 'stateMessage.noReason' };
      if (cloud !== 'gcp') {
        const project = `dimo-node-${id}`;
        return { key: 'stateMessage.diedAws', values: { region, project } };
      }
      const project = gcp?.project ?? '';
      const job = 'dimo-nodectl';
      return { key: 'stateMessage.diedGcp', values: { region, project, job } };
    },
  ],
  [/^no report from the runner/, () => ({ key: 'stateMessage.noReport' })],
  [
    /^the run did not end within (\d+) hours/,
    ([, hours]) => ({ key: 'stateMessage.overran', values: { hours } }),
  ],
  [/^the run failed and gave no reason/, () => ({ key: 'stateMessage.noReason' })],
  [
    /^cancelled$/,
    (_, { command }) => ({
      key:
        command === 'destroy'
          ? 'stateMessage.deleteNotStarted'
          : 'stateMessage.cancelled',
    }),
  ],
  [
    new RegExp(
      `^${REFUSED}(destroy-not-allowed|release-floor|bad-signature|bad-image|expired|bad-job)$`,
    ),
    ([, refusal]) => ({ key: refusalKey(refusal) }),
  ],
];

/**
 * The copy for something node-control said, or null when it isn't one of its
 * fixed messages: nodectl's or AWS's own words, to show as they are.
 */
export const copyOf = (message: string, about: About = {}): Copy | null => {
  for (const [pattern, say] of MESSAGES) {
    const match = pattern.exec(message);
    if (match) return say(match, about);
  }
  return null;
};
