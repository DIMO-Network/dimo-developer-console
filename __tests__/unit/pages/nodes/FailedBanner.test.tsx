import React from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import en from '../../../../messages/en/nodes.json';
import { FailedBanner } from '@/app/nodes/[id]/components/FailedBanner';
import { DELETE_BY_HAND_URL, RUN_NODECTL_URL } from '@/app/nodes/components/docs';
import {
  byoNode,
  connection,
  gcpNode,
  managedNode,
  mockApi,
  nodeRoutes,
  refusal,
  renderWithQuery,
  run,
  whole,
} from '@/app/nodes/__fixtures__/nodes';
import type { JobCommand, Node, RunWithEvents } from '@/types/node';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const originalFetch = global.fetch;
const jobs = (node: Node) => `POST /api/nodes/${node.id}/jobs`;

const show = (node: Node, runs: RunWithEvents[] = [], job: unknown = {}) => {
  const api = mockApi({ ...nodeRoutes(node, runs), [jobs(node)]: job });
  const view = renderWithQuery(<FailedBanner node={node} runs={runs} />);
  return { ...api, ...view };
};
const failed = (command: RunWithEvents['command'], over: Partial<RunWithEvents> = {}) =>
  run({ command, state: 'failed', message: 'it broke', ...over });
const button = (name: string) => screen.queryByRole('button', { name });
const byoFailed = (over: Partial<Node> = {}) =>
  byoNode({ state: 'failed', release: null, ...over });
const STOPPED = 'the delete stopped part way: some resources are still in your account';

describe('failure banner', () => {
  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('names the failed step and shows its message', async () => {
    const message = 'DNS01: _acme-challenge not found';
    show(byoFailed(), [
      failed('create', {
        message,
        events: [
          { state: 'running', step: 'infra', time: '2026-12-18T13:40:00Z' },
          {
            state: 'failed',
            step: 'certificates',
            message,
            time: '2026-12-18T13:45:00Z',
          },
        ],
      }),
    ]);
    expect(await screen.findByText('Create failed at Issue certificates')).toBeVisible();
    expect(screen.getByText(message)).toBeVisible();
    expect(
      screen.getByText(
        whole("Stuck? Email developer-support@dimo.org with the node's name."),
      ),
    ).toBeVisible();
  });

  it('shows the raw step id for an unknown step', async () => {
    show(byoFailed(), [
      failed('create', {
        events: [{ state: 'failed', step: 'warp-drive', time: '2026-12-18T13:45:00Z' }],
      }),
    ]);
    expect(await screen.findByText('Create failed at warp-drive')).toBeVisible();
  });

  it('Retry queues a create job', async () => {
    const node = byoFailed();
    const { sent } = show(node, [failed('create')]);
    fireEvent.click(button('Retry')!);
    await waitFor(() => expect(sent(jobs(node))).toEqual([{ command: 'create' }]));
  });

  it('shows the stateMessage and Retry for a failed managed node with no run', async () => {
    const stateMessage = "DIMO could not create this node's AWS account";
    const node = managedNode({ state: 'failed', release: null, stateMessage });
    const { sent } = show(node);
    expect(screen.getByText('Setup failed')).toBeVisible();
    expect(screen.getByText(en.stateMessage.noAccount)).toBeVisible();
    fireEvent.click(button('Retry')!);
    await waitFor(() => expect(sent(jobs(node))).toEqual([{ command: 'create' }]));
  });

  it('says there are no details yet without a run or a stateMessage', () => {
    show(managedNode({ state: 'failed' }));
    expect(screen.getByText('No details yet.')).toBeVisible();
  });

  it('offers Retry on a managed node whose last run was a destroy', () => {
    show(managedNode({ state: 'failed' }), [failed('destroy')]);
    expect(button('Retry')).toBeEnabled();
  });

  it.each(['deploying', 'destroying', 'pending-connect', 'retired'] as const)(
    'is hidden while %s, whatever the last run',
    (state) => {
      const { container } = show(byoNode({ state }), [failed('create')]);
      expect(container).toBeEmptyDOMElement();
    },
  );

  it('ignores drift and preview runs', () => {
    const drift = failed('drift', { queuedAt: '2026-12-20T00:00:00Z' });
    const { container, unmount } = show(byoNode(), [drift]);
    expect(container).toBeEmptyDOMElement();
    unmount();
    show(byoFailed(), [drift, failed('create')]);
    expect(screen.getByText('Create failed')).toBeVisible();
    expect(button('Retry')).toBeEnabled();
  });

  it("a BYO node AWS won't let build shows what to ask for and Retry", async () => {
    const message = 'CodeBuild capacity in us-east-2: Cannot have more than 0 builds';
    const stateMessage =
      'AWS is not letting this account run CodeBuild builds yet. Ask AWS to raise the CodeBuild concurrent-build quota, then retry.';
    const node = byoFailed({ stateMessage });
    const { sent } = show(node, [failed('create', { message })]);
    expect(screen.getByText(message)).toBeVisible();
    expect(screen.getByText(en.stateMessage.noBuilds)).toBeVisible();
    fireEvent.click(button('Retry')!);
    await waitFor(() => expect(sent(jobs(node))).toEqual([{ command: 'create' }]));
  });

  const COMMANDS: (JobCommand | 'none')[] = [
    'none',
    'create',
    'upgrade',
    'verify',
    'destroy',
  ];
  const { release } = byoNode();
  it.each(
    COMMANDS.flatMap((command) =>
      (['managed', 'byo'] as const).flatMap((mode) =>
        [release, null].map((r) => [mode, command, r?.name ?? 'no release', r] as const),
      ),
    ),
  )('every failed node has a button: %s, last run %s, %s', (mode, command, _name, r) => {
    const over = { state: 'failed', release: r } as const;
    show(
      mode === 'managed' ? managedNode(over) : byoNode(over),
      command === 'none' ? [] : [failed(command)],
    );
    const retryCreate = mode === 'managed' || !r;
    expect(!!button('Retry')).toBe(retryCreate);
    expect(!!button('Check again')).toBe(!retryCreate);
    expect(!!button('Retry update')).toBe(!retryCreate && command === 'upgrade');
  });

  it('a failed BYO node whose runner is gone points at the reconnect panel', () => {
    show(byoFailed({ connection: connection({ state: 'disconnected' }) }), [
      failed('create'),
    ]);
    expect(
      screen.getByText(
        /A retry starts only once it checks in again\. Reconnect it above/,
      ),
    ).toBeVisible();
    expect(screen.queryByText(/deploy a new one/i)).toBeNull();
    expect(button('Retry')).toBeEnabled();
  });

  it.each([
    ['destroy failed', [failed('destroy')]],
    [
      'destroy refused',
      [run({ command: 'destroy', state: 'refused', refusal: 'expired' })],
    ],
    ['verify failed', [failed('verify')]],
    ['none', []],
  ] as [string, RunWithEvents[]][])(
    'a delete that stopped part way offers Delete again and Check again, never Retry: %s',
    async (_name, runs) => {
      const node = byoNode({ state: 'failed', stateMessage: STOPPED });
      const { sent, unmount } = show(node, runs);
      expect(
        screen.getByRole('heading', { name: en.failed.deleteStopped }),
      ).toBeVisible();
      expect(screen.getAllByText(en.failed.deleteStopped)).toHaveLength(1);
      expect(screen.getByRole('link', { name: 'Delete again' })).toHaveAttribute(
        'href',
        '#delete-node',
      );
      expect(button('Retry')).toBeNull();
      expect(button('Retry update')).toBeNull();
      fireEvent.click(button('Check again')!);
      await waitFor(() => expect(sent(jobs(node))).toEqual([{ command: 'verify' }]));
      unmount();
      show({ ...node, release: null }, runs);
      expect(button('Check again')).toBeNull();
      expect(button('Retry')).toBeNull();
    },
  );

  it('a delete that can never work leads to Remove from DIMO, not to another delete', async () => {
    // As dimo-node's cmd/nodectl/lost_state.go writes it.
    const message =
      "choose Remove from DIMO on the node's page, then delete the node by hand in the AWS console, region us-east-2. Nobody can do it for you: its saved state is gone from s3://123456789012-dimo-pulumi-state/. Nothing was deleted now. What to delete: cluster dsn-acme-fleet, network, other buckets, keys, secrets, roles";
    const node = byoNode({ state: 'failed', stateMessage: STOPPED });
    show(node, [failed('destroy', { message })]);
    expect(screen.getByRole('heading', { name: en.failed.stateGone })).toBeVisible();
    expect(screen.getByText(message)).toBeVisible();
    expect(screen.getByRole('link', { name: en.failed.byHand })).toHaveAttribute(
      'href',
      DELETE_BY_HAND_URL,
    );
    expect(screen.queryByRole('link', { name: 'Delete again' })).toBeNull();
    expect(button('Check again')).toBeNull();
    fireEvent.click(button(en.retire.button)!);
    expect(
      await screen.findByText(/Then delete its servers and data by hand/),
    ).toBeVisible();
    expect(screen.queryByText(/use Delete node instead/)).toBeNull();
  });

  it('a managed node with the same message gets Retry as before', () => {
    show(managedNode({ state: 'failed', stateMessage: STOPPED }));
    expect(button('Retry')).toBeEnabled();
    expect(screen.queryByRole('link', { name: 'Delete again' })).toBeNull();
  });

  it('Retry update and Check again queue their jobs on a running node', async () => {
    const node = byoNode();
    const upgrade = show(node, [failed('upgrade')]);
    fireEvent.click(button('Retry update')!);
    await waitFor(() =>
      expect(upgrade.sent(jobs(node))).toEqual([{ command: 'upgrade' }]),
    );
    expect(button('Check again')).toBeNull();
    upgrade.unmount();
    const verify = show(node, [failed('verify')]);
    fireEvent.click(button('Check again')!);
    await waitFor(() => expect(verify.sent(jobs(node))).toEqual([{ command: 'verify' }]));
  });

  describe('what a deploy left behind when it failed', () => {
    const { built } = en.failed;
    const at = (step: string): RunWithEvents['events'] => [
      { state: 'running', step, time: '2026-12-18T13:40:00Z' },
    ];
    const earlier = (over: Partial<RunWithEvents>) =>
      run({ runId: 'earlier', queuedAt: '2026-12-18T10:00:00Z', ...over });
    const settle = () => act(async () => new Promise((done) => setTimeout(done, 20)));

    it.each([
      ['it was making the cluster', [failed('create', { events: at('kube-cluster') })]],
      ['the first part was done', [failed('create'), earlier({ state: 'succeeded' })]],
      [
        'the try before it got further',
        [failed('create'), earlier({ state: 'failed', events: at('operators') })],
      ],
    ])('costs its owner, and they read it: %s', async (_, runs) => {
      show(byoFailed(), runs);
      expect(await screen.findByText(built)).toBeVisible();
      expect(screen.getByRole('link', { name: 'Delete node' })).toHaveAttribute(
        'href',
        '#delete-node',
      );
      expect(button('Retry')).toBeEnabled();
    });

    it.each([
      ['it ended in its first checks', byoFailed(), [failed('create')]],
      [
        'the node was finished once',
        byoNode({ state: 'failed' }),
        [failed('upgrade', { events: at('apply') })],
      ],
      [
        "the account is DIMO's",
        managedNode({ state: 'failed', release: null }),
        [failed('create', { events: at('apps') })],
      ],
      [
        'a delete stopped, which has words of its own',
        byoFailed({ stateMessage: STOPPED }),
        [failed('destroy'), earlier({ state: 'succeeded' })],
      ],
    ])('is not spoken of where %s', async (_, node, runs) => {
      show(node, runs);
      await settle();
      expect(screen.queryByText(built)).toBeNull();
    });
  });

  describe('an update to a release that DIMO stopped since', () => {
    const { halted, repair, retryUpdate } = en.failed;
    const onNext = failed('upgrade', { releaseSeq: 13 });
    const release = (seq: number) => ({
      seq,
      name: `2026.12.${seq + 6}`,
      createdAt: '2026-12-18T00:00:00Z',
    });

    it.each([
      ['the one it has', byoNode().release],
      ['none', null],
    ])(
      'says so, and offers a repair, while %s is offered',
      async (_, availableRelease) => {
        const node = byoNode({ availableRelease });
        const { sent } = show(node, [onNext]);
        expect(screen.getByText(halted.replace('{name}', '2026.12.18'))).toBeVisible();
        expect(document.body).not.toHaveTextContent('13');
        expect(button(retryUpdate)).toBeNull();
        fireEvent.click(button(repair)!);
        await waitFor(() => expect(sent(jobs(node))).toEqual([{ command: 'upgrade' }]));
      },
    );

    it('retries one that is still on offer', () => {
      show(byoNode({ availableRelease: release(13) }), [onNext]);
      expect(button(retryUpdate)).toBeEnabled();
      expect(button(repair)).toBeNull();
      expect(document.body).not.toHaveTextContent(/has stopped this release/);
    });

    it('moves on to a newer one, which the overview names', () => {
      show(byoNode({ availableRelease: release(14) }), [onNext]);
      expect(button(en.detail.update)).toBeEnabled();
      expect(button(retryUpdate)).toBeNull();
      expect(document.body).not.toHaveTextContent(/has stopped this release/);
    });
  });

  // Its runner reports it, in words that say nothing to an owner.
  describe('a run that died in the cloud without a report', () => {
    const message = 'the executor ended without finishing: FAILED';
    const died = failed('create', { message });

    it.each([
      [
        'AWS',
        byoFailed({ stateMessage: message }),
        /AWS account ended.*Try again first.*CodeBuild in us-east-2, then the project dimo-node-acme-fleet\./,
      ],
      [
        'Google Cloud',
        gcpNode({ state: 'failed', release: null, stateMessage: message }),
        /Google Cloud project ended.*Try again first.*Cloud Run in the project acme-dimo-node, then the job dimo-nodectl in us-central1\./,
      ],
    ])('on %s says to retry, and where its log is', (_, node, words) => {
      show(node, [died]);
      expect(screen.getAllByText(words)).toHaveLength(1);
      expect(button('Retry')).toBeEnabled();
      expect(document.body).not.toHaveTextContent(/executor/);
    });

    it("in an account of DIMO's leads nowhere the owner can't go", () => {
      show(managedNode({ state: 'failed', release: null }), [died]);
      expect(screen.getByText(en.stateMessage.managedRunFailed)).toBeVisible();
    });
  });

  it.each([
    ['disconnected', byoNode({ state: 'disconnected' })],
    ['needs-connection-update', byoNode({ state: 'needs-connection-update' })],
    ['paused', byoNode({ connection: connection({ paused: true }) })],
  ])('offers no Retry update or Check again on a %s node', (_name, node) => {
    show(node, [failed('upgrade')]);
    expect(screen.getByText('Update failed')).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('an expired run shows no report from the runner', async () => {
    show(byoFailed(), [failed('create', { message: 'no report from the runner' })]);
    expect(screen.getByText('Create failed')).toBeVisible();
    expect(screen.getByText(en.stateMessage.noReport)).toBeVisible();
  });

  it.each([
    ['destroy-not-allowed', en.refusal.destroyNotAllowed],
    ['release-floor', en.refusal.releaseFloor],
    ['bad-signature', en.refusal.badSignature],
    ['bad-image', en.refusal.badImage],
    ['expired', en.refusal.expired],
    ['bad-job', en.refusal.badJob],
  ] as const)('shows the refusal copy for %s', (code, copy) => {
    show(byoNode(), [
      run({
        command: 'upgrade',
        state: 'refused',
        refusal: code,
        message: 'flag -foo not allowed',
      }),
    ]);
    expect(screen.getByText(copy)).toBeVisible();
    expect(screen.getByText('flag -foo not allowed')).toBeVisible();
  });

  it('a job refused because of a lock says how to clear it', () => {
    show(byoNode(), [
      run({
        command: 'upgrade',
        state: 'refused',
        refusal: 'bad-job',
        message: 'a nodectl run outside DIMO holds the lock',
      }),
    ]);
    expect(screen.getByText(/Another nodectl run holds this node's lock/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Run nodectl yourself' })).toHaveAttribute(
      'href',
      RUN_NODECTL_URL,
    );
    expect(screen.queryByText(/malformed/)).toBeNull();
  });

  it('leaves a refused delete of a running node to the delete section', () => {
    const { container } = show(byoNode(), [
      run({ command: 'destroy', state: 'refused', refusal: 'destroy-not-allowed' }),
    ]);
    expect(container).toBeEmptyDOMElement();
  });

  it('a failed node whose delete was refused still gets its way out here', () => {
    show(byoNode({ state: 'failed' }), [
      run({ command: 'destroy', state: 'refused', refusal: 'destroy-not-allowed' }),
    ]);
    expect(screen.getByText('This node needs attention')).toBeVisible();
    expect(screen.queryByText(en.refusal.destroyNotAllowed)).toBeNull();
    expect(button('Check again')).toBeEnabled();
  });

  it('names what failed before a refused delete', async () => {
    show(byoNode({ state: 'failed' }), [
      run({
        runId: '1b6f1c1e-7f0f-4a55-9d9b-0f0f5a1c2d3e',
        command: 'destroy',
        state: 'refused',
        refusal: 'destroy-not-allowed',
        queuedAt: '2026-12-20T00:00:00Z',
      }),
      failed('upgrade', {
        queuedAt: '2026-12-19T00:00:00Z',
        events: [{ state: 'failed', step: 'apply', time: '2026-12-19T00:05:00Z' }],
      }),
    ]);
    expect(await screen.findByText('Update failed at Apply the update')).toBeVisible();
    expect(screen.getByText('it broke')).toBeVisible();
    expect(button('Retry update')).toBeEnabled();
  });

  it('offers no Retry on a paused node that never finished its create', () => {
    show(byoFailed({ connection: connection({ paused: true }) }), [failed('create')]);
    expect(screen.getByText('Create failed')).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it("says when the reason didn't load, instead of that there is none", () => {
    renderWithQuery(
      <FailedBanner node={byoNode({ state: 'failed' })} runs={undefined} runsFailed />,
    );
    expect(screen.getByText(en.failed.runsUnavailable)).toBeVisible();
    expect(screen.queryByText('No details yet.')).toBeNull();
  });

  it.each([
    [refusal(409, 'wrong-state'), 'Already in progress.'],
    [
      refusal(409, 'wrong-state', { message: 'runner paused by the account owner' }),
      en.errors.resumeFirst,
    ],
    [
      refusal(409, 'wrong-state', {
        message: 'the delete stopped part way; delete it again to finish',
      }),
      en.errors.deleteFirst,
    ],
    [
      refusal(409, 'wrong-state', {
        message: 'the release was halted just now; try again',
      }),
      en.errors.releaseHalted,
    ],
    [
      refusal(409, 'wrong-state', { message: 'the node already ran a newer release' }),
      en.errors.newerRelease,
    ],
    [refusal(401, 'SESSION_EXPIRED'), 'Your session ended. Sign in again.'],
  ])('words a refused retry', async (answer, copy) => {
    show(byoFailed(), [failed('create')], answer);
    fireEvent.click(button('Retry')!);
    expect(await screen.findByRole('alert')).toHaveTextContent(copy);
  });
});
