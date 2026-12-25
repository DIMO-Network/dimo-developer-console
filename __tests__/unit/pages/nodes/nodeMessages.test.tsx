import React from 'react';
import { screen, waitFor } from '@testing-library/react';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));

import en from '../../../../messages/en/nodes.json';
import { NodeView } from '@/app/nodes/[id]/components/NodeView';
import {
  byoNode,
  connection,
  gcpNode,
  managedNode,
  mockApi,
  nodeRoutes,
  renderWithQuery,
  run,
} from '@/app/nodes/__fixtures__/nodes';
import type { Node, NodeState, RunWithEvents } from '@/types/node';
import { copyOf } from '@/utils/nodeMessages';

// Everything node-control sets a node's stateMessage to, with the states it
// does that in: internal/lifecycle, internal/managed and internal/view of its
// branch integration/all at 1f9af5b. Whatever the state, the screen says it.

const UPDATE = 'update your connection: this job needs runner template v3';
const NEW_KEY = 'update your connection: DIMO changed its job-signing key';
const BAD_KEY = 'connection changed: check the job-signing key';
const PAUSED = 'runner paused by the account owner';
const TAKEN =
  'this hostname belongs to another node: retire that one, or make this node again with another hostname. If the domain is yours, write to developer-support@dimo.org';
const CAPACITY = 'waiting for AWS capacity; this retries by itself';
const RUN = '0b6f1c1e-7f0f-4a55-9d9b-0f0f5a1c2d3e';
const EMAIL = 'developer-support@dimo.org';
const say = en.stateMessage;

type Case = [message: string, states: NodeState[], shown: string];

const BYO: Case[] = [
  [UPDATE, ['needs-connection-update', 'deploying', 'failed'], en.connect.update.title],
  [NEW_KEY, ['needs-connection-update', 'deploying', 'failed'], en.connect.update.keyAws],
  // A runner that enrolled early, and one whose node is being deleted: no
  // update link is to be had, so the page says what to do.
  [UPDATE, ['pending-records', 'destroying'], say.update],
  [NEW_KEY, ['pending-records', 'destroying'], say.update],
  [
    BAD_KEY,
    ['pending-records', 'deploying', 'running', 'disconnected', 'destroying'],
    say.signingKey,
  ],
  [
    PAUSED,
    [
      'pending-records',
      'deploying',
      'running',
      'needs-connection-update',
      'disconnected',
      'destroying',
    ],
    'Set RunnerPaused to false',
  ],
  [TAKEN, ['pending-records'], 'nodes.acme.com already belongs to another node'],
  [
    'your runner stopped checking in before it started the deploy: reconnect it, then retry',
    ['failed'],
    say.runnerGone,
  ],
  [
    'reported name servers do not serve acme-fleet.node-delegation.net',
    ['failed'],
    say.nameServers.replace('{zone}', 'acme-fleet.node-delegation.net'),
  ],
  [
    'AWS is not letting this account run CodeBuild builds yet. Ask AWS to raise the CodeBuild concurrent-build quota, then retry.',
    ['failed'],
    say.noBuilds,
  ],
  [
    'the delete stopped part way; delete it again to finish',
    ['failed'],
    en.failed.deleteStopped,
  ],
  [
    'destroy did not run: destroy-not-allowed',
    ['failed'],
    `${say.deleteNotRun} ${en.refusal.destroyNotAllowed}`,
  ],
  [
    'destroy did not run: not started within 30 minutes',
    ['failed'],
    `${say.deleteNotRun} ${say.notStarted.replace('{minutes}', '30')}`,
  ],
  [
    'destroy did not run: CodeBuild said no',
    ['failed'],
    `${say.deleteNotRun} CodeBuild said no`,
  ],
  [
    `the runner did not start create run ${RUN} within 30 minutes`,
    ['failed'],
    say.notStarted.replace('{minutes}', '30'),
  ],
  ['no report from the runner for 3h', ['failed'], say.noReport],
  [
    'the run did not end within 12 hours',
    ['failed'],
    say.overran.replace('{hours}', '12'),
  ],
  ['the run failed and gave no reason', ['failed'], say.noReason],
  [
    'the executor ended without finishing: STOPPED',
    ['failed'],
    say.diedAws
      .replace('{region}', 'us-east-2')
      .replace('{project}', 'dimo-node-acme-fleet'),
  ],
  ['runner refused the job: bad-image', ['failed'], en.refusal.badImage],
  // nodectl's or AWS's own words stay as they are.
  ['AccessDenied: not authorized', ['failed'], 'AccessDenied: not authorized'],
];

const MANAGED: Case[] = [
  [
    'the run failed in the account that DIMO runs for this node',
    ['failed'],
    say.managedRunFailed,
  ],
  [
    UPDATE,
    ['needs-connection-update', 'deploying', 'destroying'],
    en.detail.managedUpdating,
  ],
  [BAD_KEY, ['running', 'deploying', 'destroying'], en.detail.managedUpdating],
  [
    "the runner in this node's account stopped checking in before it started the deploy: retry",
    ['failed'],
    say.managedRunnerGone,
  ],
  [CAPACITY, ['deploying'], say.capacity],
  [
    'DIMO is checking the release this node needs; the deploy goes on by itself',
    ['deploying'],
    say.releaseHalted,
  ],
  [
    "AWS has not raised this account's vCPU quota after 72 hours; retry later",
    ['failed'],
    say.capacityGivenUp,
  ],
  [
    "AWS has not raised this account's CodeBuild quota after 72 hours; retry later",
    ['failed'],
    say.capacityGivenUp,
  ],
  ['the delete was cancelled; retry to check this node', ['failed'], say.deleteCancelled],
  ['Creating an AWS account for this node', ['pending-connect'], say.creating],
  [
    'Waiting for AWS account capacity; this retries by itself',
    ['pending-connect'],
    say.accountCapacity,
  ],
  [
    'Waiting for AWS account closure capacity; this retries by itself',
    ['destroying'],
    say.closureCapacity,
  ],
  [
    'AWS allows closing this account on 2027-01-04',
    ['destroying'],
    say.closing.replace('{date}', 'January 4, 2027'),
  ],
  ['Removing this node', ['destroying'], say.removing],
  ["DIMO could not create this node's AWS account", ['failed'], say.noAccount],
  [
    "DIMO could not install the runner in this node's AWS account",
    ['failed'],
    say.noRunner,
  ],
  ["Removing this node's resources failed", ['failed'], say.removeFailed],
  ["DIMO could not close this node's AWS account", ['failed'], say.closeFailed],
];

const VERBATIM = ['AccessDenied: not authorized'];
const each = (cases: Case[]) =>
  cases.flatMap(([message, states, shown]) =>
    states.map((state) => [state, message, shown.replace('{email}', EMAIL)] as const),
  );

const originalFetch = global.fetch;
const show = (node: Node, runs: RunWithEvents[] = [], extra: object = {}) => {
  mockApi({
    ...nodeRoutes(node, runs),
    'GET /api/me/nodes': { allowed: true, hasNodes: true },
    ...extra,
  });
  return renderWithQuery(<NodeView id={node.id} />);
};
const text = () => document.body.textContent!;

describe("node-control's messages", () => {
  afterAll(() => {
    global.fetch = originalFetch;
  });

  it.each(each(BYO))('your cloud, %s: %s', async (state, stateMessage, shown) => {
    const paused = stateMessage === PAUSED;
    show(byoNode({ state, stateMessage, connection: connection({ paused }) }));
    await waitFor(() => expect(text()).toContain(shown));
    if (!VERBATIM.includes(stateMessage)) expect(text()).not.toContain(stateMessage);
  });

  it.each(each(MANAGED))("DIMO's cloud, %s: %s", async (state, stateMessage, shown) => {
    show(managedNode({ state, stateMessage }));
    await waitFor(() => expect(text()).toContain(shown));
    expect(text()).not.toContain(stateMessage);
  });

  it('knows each of them, and nothing else', () => {
    for (const [message] of [...BYO, ...MANAGED]) {
      expect([message, copyOf(message) !== null]).toEqual([
        message,
        !VERBATIM.includes(message),
      ]);
    }
  });

  it('shows the message while the runs are down', async () => {
    show(managedNode({ state: 'deploying', stateMessage: CAPACITY }), [], {
      'GET /api/nodes/demo-lab/runs': { __status: 502, code: 'unreachable' },
    });
    await waitFor(() => expect(text()).toContain(en.progress.unavailable));
    expect(text()).toContain(say.capacity);
  });

  it('says how to resume a runner paused in the middle of a deploy', async () => {
    const paused = { stateMessage: PAUSED, connection: connection({ paused: true }) };
    const { unmount } = show(byoNode({ state: 'deploying', ...paused }));
    await waitFor(() => expect(text()).toContain('Set RunnerPaused to false'));
    // Nothing goes on by itself now.
    expect(text()).not.toContain(en.progress.leave.title);
    unmount();
    show(gcpNode({ state: 'deploying', ...paused }));
    await waitFor(() => expect(text()).toContain('-resume'));
  });

  describe('a hostname another node has', () => {
    const taken = byoNode({ state: 'pending-records', stateMessage: TAKEN });

    it('says what the owner can do, and offers no Next', async () => {
      show(taken);
      await waitFor(() => expect(text()).toContain(en.records.taken.body));
      expect(text()).toContain(en.records.taken.other);
      expect(text()).toContain(en.records.taken.help.replace('{email}', EMAIL));
      expect(screen.getByRole('link', { name: 'your list of nodes' })).toHaveAttribute(
        'href',
        '/nodes',
      );
      expect(screen.getByRole('button', { name: 'Cancel setup' })).toBeEnabled();
      expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
      expect(text()).not.toContain(en.records.unlocks);
    });

    it('keeps Next off while anything else holds the node up', async () => {
      show({ ...taken, stateMessage: BAD_KEY });
      expect(await screen.findByRole('button', { name: 'Next' })).toBeDisabled();
    });
  });

  describe('a run that never told', () => {
    const ended = (command: RunWithEvents['command'], message: string) =>
      run({ command, state: 'failed', message });

    it.each([
      ['destroy', 'cancelled', say.deleteNotStarted],
      ['upgrade', 'cancelled', say.cancelled],
      ['upgrade', 'no report from the runner', say.noReport],
      ['verify', 'the run did not end within 6 hours', 'within 6 hours'],
    ] as const)('%s, %s', async (command, message, shown) => {
      show(byoNode(), [ended(command, message)]);
      await waitFor(() => expect(text()).toContain(shown));
      expect(screen.queryByText(message)).toBeNull();
    });

    it("leaves a cancelled run's word out where the node says why", async () => {
      show(
        byoNode({
          state: 'failed',
          release: null,
          stateMessage:
            'your runner stopped checking in before it started the deploy: reconnect it, then retry',
        }),
        [ended('create', 'cancelled')],
      );
      await waitFor(() => expect(text()).toContain(say.runnerGone));
      expect(text()).not.toContain(say.cancelled);
    });

    it('says a refusal once', async () => {
      show(
        byoNode({ state: 'failed', stateMessage: 'runner refused the job: bad-image' }),
        [run({ command: 'upgrade', state: 'refused', refusal: 'bad-image' })],
      );
      await waitFor(() => expect(text()).toContain('Update failed'));
      expect(text().split(en.refusal.badImage)).toHaveLength(2);
    });
  });
});
