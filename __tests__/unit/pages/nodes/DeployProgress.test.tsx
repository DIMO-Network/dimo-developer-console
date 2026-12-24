import React from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';

const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

import en from '../../../../messages/en/nodes.json';
import { DeployProgress } from '@/app/nodes/[id]/components/DeployProgress';
import {
  byoNode,
  connection,
  gcpNode,
  managedNode,
  mockApi,
  nodeRoutes,
  records,
  renderWithQuery,
  refusal,
  run,
  RUN_ID,
  whole,
} from '@/app/nodes/__fixtures__/nodes';
import type { Node, RunWithEvents } from '@/types/node';

const originalFetch = global.fetch;
const CAPACITY = 'waiting for AWS capacity; this retries by itself';
const show = (node: Node, runs: RunWithEvents[] = [], extra: object = {}) => {
  const api = mockApi({ ...nodeRoutes(node, runs), ...extra });
  return { ...api, ...renderWithQuery(<DeployProgress node={node} />) };
};
const deploying = (over: Partial<Node> = {}) => byoNode({ state: 'deploying', ...over });
const current = () => screen.getAllByRole('listitem', { current: 'step' });
const operators = run({
  events: [
    {
      state: 'running',
      step: 'cloud-dependencies',
      stepTotal: 8,
      time: '2026-12-18T13:25:00Z',
    },
    {
      state: 'running',
      step: 'operators',
      stepTotal: 8,
      message: 'installing 9 operators',
      time: '2026-12-18T13:37:04Z',
    },
  ],
});
const partial = run({
  state: 'succeeded',
  events: [
    {
      state: 'running',
      step: 'kube-cluster',
      stepTotal: 2,
      time: '2026-12-18T13:21:00Z',
    },
    {
      state: 'running',
      step: 'cloud-dependencies',
      stepTotal: 2,
      time: '2026-12-18T13:25:00Z',
    },
    { state: 'succeeded', time: '2026-12-18T13:30:00Z' },
  ],
});
const capacityFailure = run({
  state: 'failed',
  message: 'CodeBuild capacity in us-east-2: Cannot have more than 0 builds in queue',
  events: [{ state: 'failed', time: '2026-12-18T13:21:00Z' }],
});
const inThirtyDays = () => new Date(Date.now() + 30 * 86_400_000).toISOString();

describe('deploy progress', () => {
  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('shows Step 3 of 8, the step labels and the log lines', async () => {
    show(deploying(), [operators]);
    expect(await screen.findByText('Step 3 of 8')).toBeInTheDocument();
    expect(screen.getByText('Deploying acme-fleet')).toBeInTheDocument();
    expect(current()).toHaveLength(1);
    expect(current()[0]).toHaveTextContent('Install operators');
    expect(screen.getByText('Set up cloud resources')).toBeInTheDocument();
    expect(screen.getByText("Deploy the node's services")).toBeInTheDocument();
    expect(
      screen.getByText(/operators {2}running {2}installing 9 operators/, {
        normalizer: (text) => text,
      }),
    ).toBeInTheDocument();
  });

  it('shows the DNS row between the two create runs', async () => {
    show(deploying(), [partial]);
    expect(
      await screen.findByText(/Connecting your node's DNS\. The rest of the deploy/),
    ).toBeInTheDocument();
    expect(current()).toHaveLength(1);
    expect(current()[0]).toHaveTextContent('DNS');
    expect(screen.queryByText(/^Step/)).toBeNull();
  });

  describe('what earlier runs of the same create finished stays done', () => {
    const queuedAt = '2026-12-18T13:40:00Z';
    const second = (over: Partial<RunWithEvents> = {}) =>
      run({ runId: 'second', queuedAt, state: 'queued', startedAt: null, ...over });
    const rows = () =>
      screen
        .getAllByRole('listitem')
        .filter((item) => item.closest('section')?.querySelector('[role=progressbar]'));
    const done = () => rows().filter((row) => row.querySelector('.text-positive')).length;
    const bar = () => screen.getByRole('progressbar').getAttribute('aria-valuenow');
    const at = (step: string, stepIndex: number): RunWithEvents['events'][number] => ({
      state: 'running',
      step,
      stepIndex,
      stepTotal: 8,
      time: '2026-12-18T13:41:00Z',
    });

    it('while the second one waits to start', async () => {
      show(deploying(), [second(), partial]);
      await waitFor(() => expect(done()).toBe(2));
      expect(rows()[2]).toHaveTextContent(en.progress.queued);
      expect(rows()).toHaveLength(9);
      expect(bar()).toBe('2');
      // The log of what is done so far stays until there is a newer one.
      expect(screen.getByText(/13:21:00|:21:00/)).toBeInTheDocument();
    });

    it.each([
      ['starts', []],
      ['goes over the first steps again', [at('kube-cluster', 1)]],
    ])('while the second one %s', async (_, events) => {
      show(deploying(), [second({ state: 'running', events }), partial]);
      await waitFor(() => expect(done()).toBe(2));
      expect(current()[0]).toHaveTextContent(en.steps.operators);
      expect(screen.getByText('Step 3 of 8')).toBeInTheDocument();
    });

    it('and the second one goes on from there', async () => {
      const events = [at('operators', 3), at('infra', 4)];
      show(deploying(), [second({ state: 'running', events }), partial]);
      expect(await screen.findByText('Step 4 of 8')).toBeInTheDocument();
      await waitFor(() => expect(done()).toBe(3));
    });

    it('and after one that failed on the way', async () => {
      const failed = second({
        state: 'failed',
        events: [at('apps', 6), { ...at('apps', 6), state: 'failed' }],
      });
      const third = run({
        runId: 'third',
        queuedAt: '2026-12-18T15:00:00Z',
        state: 'queued',
      });
      show(deploying(), [third, failed, partial]);
      await waitFor(() => expect(done()).toBe(5));
      expect(rows()[5]).toHaveTextContent(en.progress.queued);
    });
  });

  it('says that the page can be left while the deploy goes on by itself', async () => {
    show(deploying(), [partial]);
    expect(await screen.findByText(/Connecting your node's DNS/)).toBeInTheDocument();
    expect(screen.getByText(en.progress.leave.title)).toBeInTheDocument();
  });

  // It would wait for them for ever.
  it('says that it waits for a record that is gone', async () => {
    show(
      deploying({
        hostnameState: 'moved',
        records: records('acme-fleet', 'nodes.acme.com', 'missing'),
      }),
      [partial],
    );
    expect(await screen.findByText(en.progress.recordsBetween)).toBeInTheDocument();
    expect(screen.queryByText(en.progress.leave.title)).toBeNull();
    expect(screen.queryByText(en.progress.dnsBetween)).toBeNull();
    expect(screen.getByText(whole(/^The records for .* are gone$/))).toBeInTheDocument();
  });

  describe('a runner that connected and never asked for the deploy', () => {
    const queued = (minutes: number) =>
      run({
        state: 'queued',
        startedAt: null,
        queuedAt: new Date(Date.now() - minutes * 60_000).toISOString(),
      });
    const never = connection({ state: 'stale', lastPollAt: null });

    it.each([
      [
        'on AWS',
        deploying({ connection: never }),
        /dimo-node-acme-fleet in AWS.*same setup link/,
      ],
      [
        'on Google Cloud',
        gcpNode({ state: 'deploying', connection: never }),
        /run the same command again/,
      ],
    ])('%s: what to look at, and what to do', async (_, node, text) => {
      show(node, [queued(5)]);
      expect(await screen.findByText(whole(text))).toBeInTheDocument();
      expect(screen.queryByText(en.progress.leave.title)).toBeNull();
    });

    it.each([
      ['in its first minutes', deploying({ connection: never }), queued(1)],
      ['when it did ask before', deploying(), queued(5)],
      [
        "on DIMO's cloud",
        managedNode({ state: 'deploying', connection: never }),
        queued(5),
      ],
    ])('says nothing %s', async (_, node, waiting) => {
      show(node, [waiting]);
      expect(await screen.findByText('Waiting to start')).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(/hasn't asked for the deploy yet/);
    });
  });

  it('shows the waiting row for a managed node before any run, with its stateMessage', async () => {
    const { container } = show(
      managedNode({ state: 'pending-connect', stateMessage: CAPACITY }),
    );
    expect(
      await screen.findByText('Preparing an AWS account for your node'),
    ).toBeInTheDocument();
    expect(screen.getByText(en.stateMessage.capacity)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/DIMO is raising/);
  });

  it('shows the account-closure wait on a destroying managed node', async () => {
    const stateMessage = 'AWS allows closing this account on 2027-01-04';
    show(
      managedNode({
        state: 'destroying',
        stateMessage,
        exportUntil: '2026-12-01T00:00:00Z',
      }),
    );
    expect(
      await screen.findByText('AWS allows closing this account on January 4, 2027.'),
    ).toBeInTheDocument();
    // Under the step in progress, once that is known.
    expect(
      await screen.findByText(
        'Nothing more is needed from you. DIMO closes the account then.',
      ),
    ).toBeInTheDocument();
    // The window is over: the node no longer answers.
    expect(screen.queryByText(/keeps serving its APIs/)).toBeNull();
  });

  it('shows a wait, not a failure, while node-control retries for AWS capacity', async () => {
    show(managedNode({ state: 'deploying', stateMessage: CAPACITY }), [capacityFailure]);
    expect(await screen.findByText('Waiting to try again')).toBeInTheDocument();
    expect(screen.getByText(en.stateMessage.capacity)).toBeInTheDocument();
    expect(screen.queryByText(/Create failed/)).toBeNull();
    expect(screen.queryByRole('button', { name: /retry/i })).toBeNull();
  });

  const HELD = 'update your connection: this job needs runner template v3';

  it('a deploying BYO node held for a newer template shows Update your connection', async () => {
    const { writes } = show(deploying({ stateMessage: HELD }), [capacityFailure], {
      'POST /api/nodes/acme-fleet/connect': { connect: {} },
    });
    expect(screen.getByText('Update your connection')).toBeInTheDocument();
    expect(
      await screen.findByText('Waiting for you to update your connection'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Waiting to try again')).toBeNull();
    expect(screen.queryByText(en.progress.leave.title)).toBeNull();
    expect(writes()).toEqual(['POST /api/nodes/acme-fleet/connect']);
  });

  it('a managed node with the same message asks for nothing', async () => {
    const { writes } = show(managedNode({ state: 'deploying', stateMessage: HELD }));
    expect(await screen.findByText(en.detail.managedUpdating)).toBeInTheDocument();
    expect(screen.queryByText('Update your connection')).toBeNull();
    expect(writes()).toEqual([]);
  });

  it('a destroying node before its destroy run is queued shows Deleting, not Deploying', async () => {
    show(byoNode({ state: 'destroying' }), [operators]);
    expect(await screen.findByText('Delete resources')).toBeInTheDocument();
    expect(screen.getByText('Deleting acme-fleet')).toBeInTheDocument();
    expect(screen.queryByText(/Deploying/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove from DIMO/ })).toBeNull();
  });

  describe('a delete that somebody else may have asked for', () => {
    const title = en.paused.stopTitle;
    const destroy = (state: 'queued' | 'running') => [
      run({ command: 'destroy', state, events: [] }),
    ];

    it('says how to pause the runner on AWS until the delete has begun', async () => {
      const { unmount } = show(byoNode({ state: 'destroying' }), destroy('queued'));
      expect(await screen.findByText('Delete resources')).toBeInTheDocument();
      expect(screen.getByText(title)).toBeInTheDocument();
      expect(
        screen.getByText(
          whole(
            'Set RunnerPaused to true. Leave everything else as it is and choose Next.',
          ),
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: en.paused.openCloudFormation }),
      ).toHaveAttribute('href', expect.stringContaining('region=us-east-2'));
      unmount();
      show(byoNode({ state: 'destroying' }), destroy('running'));
      expect(await screen.findByText('Delete resources')).toBeInTheDocument();
      expect(screen.queryByText(title)).toBeNull();
    });

    it('gives the command on Google Cloud', () => {
      show(gcpNode({ state: 'destroying' }));
      expect(screen.getByText(title)).toBeInTheDocument();
      expect(
        screen.getByText(
          (_, element) =>
            element?.tagName === 'SPAN' &&
            element.textContent ===
              'deploy/gcp/bootstrap.sh -project acme-dimo-node -region us-central1 -pause',
        ),
      ).toBeInTheDocument();
    });

    it.each([
      ['a paused runner', byoNode({ connection: connection({ paused: true }) })],
      ["DIMO's own cloud", managedNode()],
    ])('says nothing of it for %s', (_name, node) => {
      show({ ...node, state: 'destroying' });
      expect(screen.queryByText(title)).toBeNull();
    });
  });

  it('shows the export window while it lasts, and no line without one', () => {
    const { unmount } = show(
      managedNode({ state: 'destroying', exportUntil: inThirtyDays() }),
    );
    expect(
      screen.getByText(/^Your node keeps serving its APIs until \w+ \d+, \d{4}; export/),
    ).toBeInTheDocument();
    unmount();
    show(managedNode({ state: 'destroying' }));
    expect(screen.queryByText(/keeps serving its APIs/)).toBeNull();
  });

  it('polls the run every 3 seconds while running', async () => {
    jest.useFakeTimers();
    try {
      const { fetchMock } = show(deploying(), [operators]);
      const asked = () =>
        fetchMock.mock.calls.filter(([path]) => path.endsWith(RUN_ID)).length;
      await act(() => jest.advanceTimersByTimeAsync(20));
      expect(asked()).toBe(1);
      await act(() => jest.advanceTimersByTimeAsync(3_010));
      expect(asked()).toBe(2);
    } finally {
      jest.useRealTimers();
    }
  });

  const RUNS = 'GET /api/nodes/acme-fleet/runs';
  const RUN = `${RUNS}/${RUN_ID}`;

  it.each([
    ['the list of runs', RUNS],
    ['the run', RUN],
  ])(
    'says so when %s fails, and shows the progress by itself after',
    async (_n, route) => {
      jest.useFakeTimers();
      try {
        const node = deploying();
        const healthy = nodeRoutes(node, [operators]) as Record<string, unknown>;
        let down = true;
        show(node, [operators], {
          [route]: () => (down ? refusal(502, 'unreachable') : healthy[route]),
        });
        await act(() => jest.advanceTimersByTimeAsync(20_000));
        expect(screen.getByRole('alert')).toHaveTextContent(en.progress.unavailable);
        expect(screen.queryByText('Waiting to start')).toBeNull();
        down = false;
        await act(() => jest.advanceTimersByTimeAsync(60_010));
        expect(screen.getByText('Step 3 of 8')).toBeInTheDocument();
        expect(screen.queryByRole('alert')).toBeNull();
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it('keeps the steps it had, marked as old, while the run fails to refresh', async () => {
    jest.useFakeTimers();
    try {
      let down = false;
      show(deploying(), [operators], {
        [RUN]: () => (down ? refusal(502, 'unreachable') : operators),
      });
      await act(() => jest.advanceTimersByTimeAsync(20));
      expect(screen.queryByText(/showing data from/)).toBeNull();
      down = true;
      await act(() => jest.advanceTimersByTimeAsync(3_010));
      expect(screen.getByText('Step 3 of 8')).toBeInTheDocument();
      expect(screen.getByText(/Couldn't refresh, showing data from/)).toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  it('offers Delete on a deploying managed node and retires it after confirming', async () => {
    const { writes } = show(managedNode({ state: 'deploying' }), [], {
      'POST /api/nodes/demo-lab/retire': {},
    });
    fireEvent.click(screen.getByRole('button', { name: 'Delete node' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(/for 30 days/);
    expect(dialog).toHaveTextContent(
      /serving its APIs.*export what you need through them/,
    );
    expect(dialog).toHaveTextContent(/closes the AWS account/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete node' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(writes()).toEqual(['POST /api/nodes/demo-lab/retire']);
  });

  it('hides managed Delete once exportUntil is set, and never offers it on a BYO node', () => {
    const { unmount } = show(
      managedNode({ state: 'deploying', exportUntil: inThirtyDays() }),
    );
    expect(screen.queryByRole('button', { name: 'Delete node' })).toBeNull();
    unmount();
    show(deploying());
    expect(screen.queryByRole('button', { name: 'Delete node' })).toBeNull();
  });

  it('shows the bound account and Not your account? on a deploying BYO node', async () => {
    const { writes } = show(deploying(), [], {
      'POST /api/nodes/acme-fleet/retire': {},
    });
    expect(
      screen.getByText('Deploying into AWS account 441023871190.'),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Not your account? Remove from DIMO' }),
    );
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Your node stops working: its addresses under');
    // DIMO's own plumbing is none of the owner's business.
    expect(dialog).not.toHaveTextContent('node-delegation.net');
    expect(document.body.textContent).not.toMatch(/dimonodes\.net/);
    expect(writes()).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove from DIMO' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/nodes'));
    expect(writes()).toEqual(['POST /api/nodes/acme-fleet/retire']);
  });

  it('names the project on Google Cloud', () => {
    show(gcpNode({ state: 'deploying' }));
    expect(
      screen.getByText('Deploying into Google Cloud project acme-dimo-node.'),
    ).toBeInTheDocument();
  });

  it('View records shows the names and values', () => {
    show(deploying());
    expect(screen.queryByText(whole('_dimo-verify.nodes.acme.com'))).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'View records' }));
    expect(screen.getByText(whole('_dimo-verify.nodes.acme.com'))).toBeInTheDocument();
  });

  it('never mentions dimo.xyz, Cloudflare or the BYO domain on a managed node', async () => {
    const { container } = show(managedNode({ state: 'deploying' }), [operators]);
    await screen.findByText('Step 3 of 8');
    fireEvent.click(screen.getByRole('button', { name: 'Delete node' }));
    expect(container.ownerDocument.body.textContent).not.toMatch(
      /dimo\.xyz|cloudflare|node-delegation\.net/i,
    );
  });

  it('shows the log of the delete, never that of a run before it', async () => {
    const events = [
      {
        state: 'succeeded' as const,
        message: 'node is up',
        time: '2026-12-18T13:58:00Z',
      },
    ];
    const created = run({ state: 'succeeded', events });
    const { unmount } = show(byoNode({ state: 'destroying' }), [created]);
    await waitFor(() => expect(current()).toHaveLength(1));
    expect(screen.queryByText(en.progress.deleteLog)).toBeNull();
    expect(screen.queryByText(/node is up/)).toBeNull();
    unmount();
    show(byoNode({ state: 'destroying' }), [run({ command: 'destroy', events })]);
    expect(await screen.findByText(en.progress.deleteLog)).toBeInTheDocument();
  });

  it.each(['failed', 'refused'] as const)(
    'deleting again shows no log of the delete that %s before it',
    async (state) => {
      const events = [
        { state: 'failed' as const, message: 'no access', time: '2026-12-18T13:58:00Z' },
      ];
      show(byoNode({ state: 'destroying' }), [
        run({ command: 'destroy', state, events }),
      ]);
      await waitFor(() => expect(current()).toHaveLength(1));
      expect(screen.queryByText(en.progress.deleteLog)).toBeNull();
      expect(screen.queryByText(/no access/)).toBeNull();
    },
  );

  it('shows the log of a delete that is over', async () => {
    const events = [
      { state: 'succeeded' as const, message: 'all gone', time: '2026-12-18T13:58:00Z' },
    ];
    show(byoNode({ state: 'destroying' }), [
      run({ command: 'destroy', state: 'succeeded', events }),
    ]);
    expect(await screen.findByText(/all gone/)).toBeInTheDocument();
  });
});
