import React from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

import en from '../../../../messages/en/nodes.json';
import { NodeView } from '@/app/nodes/[id]/components/NodeView';
import {
  byoNode,
  connection,
  managedNode,
  mockApi,
  nodeRoutes,
  renderWithQuery,
  run,
} from '@/app/nodes/__fixtures__/nodes';
import type { Node, RunWithEvents } from '@/types/node';

// node-control leaves a node's state alone during an update or a check: only
// the runs say that something is going on.

const NEWER = { seq: 13, name: '2026.12.30', createdAt: '2026-12-30T00:00:00Z' };
const originalFetch = global.fetch;
const applying = run({
  command: 'upgrade',
  events: [
    { state: 'running', step: 'snapshot', time: '2026-12-18T13:22:00Z' },
    { state: 'running', step: 'refresh', time: '2026-12-18T13:23:00Z' },
    { state: 'running', step: 'crds', time: '2026-12-18T13:24:00Z' },
    { state: 'running', step: 'apply', time: '2026-12-18T13:25:00Z' },
  ],
});
const checking = run({ command: 'verify' });

const show = (node: Node, runs: RunWithEvents[], extra: object = {}) => {
  const api = mockApi({
    ...nodeRoutes(node, runs),
    'GET /api/me/nodes': { allowed: true, hasNodes: true },
    ...extra,
  });
  return { ...api, ...renderWithQuery(<NodeView id={node.id} />) };
};
const card = async (title: string) =>
  (await screen.findByRole('heading', { name: title })).closest('section')!;
const button = (name: string) => screen.queryByRole('button', { name });

describe('a run on a node that stays as it is', () => {
  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('shows how far an update is, and takes no second job', async () => {
    show(byoNode({ availableRelease: NEWER }), [applying]);
    const section = await card('Updating acme-fleet');
    expect(await within(section).findByText('Step 4 of 6')).toBeInTheDocument();
    expect(within(section).getByRole('listitem', { current: 'step' })).toHaveTextContent(
      en.steps.apply,
    );
    expect(section).toHaveTextContent(en.progress.keepRunner);
    expect(button('Update node')).toBeDisabled();
  });

  it('shows one that waits for its runner', async () => {
    show(byoNode(), [run({ command: 'upgrade', state: 'queued', startedAt: null })]);
    const section = await card('Updating acme-fleet');
    expect(within(section).getByRole('listitem', { current: 'step' })).toHaveTextContent(
      'Waiting to start',
    );
    expect(button('Apply settings')).toBeDisabled();
    // Deleting takes back an update that hasn't started.
    expect(button('Delete node')).toBeEnabled();
  });

  it('says that an update waits for the owner to update the connection', async () => {
    show(byoNode({ state: 'needs-connection-update' }), [
      run({ command: 'upgrade', state: 'queued', startedAt: null }),
    ]);
    expect(await card('Updating acme-fleet')).toHaveTextContent(
      en.progress.waitingUpdate,
    );
  });

  it.each(['verify', 'drift', 'preview'] as const)(
    'shows a check, whoever asked for it: %s',
    async (command) => {
      show(byoNode(), [run({ command })]);
      expect(await card('Checking acme-fleet')).toHaveTextContent(en.progress.checking);
      expect(button('Apply settings')).toBeDisabled();
    },
  );

  it('shows it while the runner is paused: the owner waits for it to end', async () => {
    show(byoNode({ connection: connection({ paused: true }) }), [applying]);
    await card('Updating acme-fleet');
    expect(screen.getByText('Runner paused by the account owner')).toBeInTheDocument();
  });

  const queued = (command: RunWithEvents['command']) =>
    run({ command, state: 'queued', startedAt: null });

  // It can wait for ever: nothing is cut off by disconnecting the runner.
  it.each(['upgrade', 'verify'] as const)(
    'asks to keep the runner only once the run has started: %s',
    async (command) => {
      const title = command === 'upgrade' ? 'Updating acme-fleet' : 'Checking acme-fleet';
      const { unmount } = show(byoNode(), [run({ command })]);
      expect(await card(title)).toHaveTextContent(en.progress.keepRunner);
      unmount();
      show(byoNode(), [queued(command)]);
      const section = await card(title);
      expect(section).toHaveTextContent(en.progress.queued);
      expect(section).not.toHaveTextContent(en.progress.keepRunner);
      expect(section).not.toHaveTextContent(en.progress.checking);
    },
  );

  it('says that nothing runs, and what starts it, while the runner is paused', async () => {
    show(byoNode({ connection: connection({ paused: true }) }), [queued('upgrade')]);
    const section = await card('Updating acme-fleet');
    expect(section).toHaveTextContent(en.progress.queuedPaused);
    expect(section).not.toHaveTextContent(en.progress.keepRunner);
  });

  describe('when the runs do not load', () => {
    const down = { __status: 503, code: 'unavailable' };
    const RUNS = 'GET /api/nodes/acme-fleet/runs';
    const node = byoNode({ availableRelease: NEWER });

    it('says that it does not know, and takes no job', async () => {
      show(node, [], { [RUNS]: down });
      expect(await screen.findByText(en.progress.unknown)).toBeInTheDocument();
      expect(button('Update node')).toBeDisabled();
    });

    it('so it does after they loaded once, and takes it back when they load again', async () => {
      jest.useFakeTimers();
      try {
        let answer: unknown = [];
        show(node, [applying], { [RUNS]: () => answer });
        await act(() => jest.advanceTimersByTimeAsync(50));
        expect(button('Update node')).toBeEnabled();
        expect(screen.queryByText(en.progress.unknown)).toBeNull();
        answer = down;
        await act(() => jest.advanceTimersByTimeAsync(61_000));
        expect(screen.getByText(en.progress.unknown)).toBeInTheDocument();
        expect(button('Update node')).toBeDisabled();
        answer = [];
        await act(() => jest.advanceTimersByTimeAsync(121_000));
        expect(screen.queryByText(en.progress.unknown)).toBeNull();
        expect(button('Update node')).toBeEnabled();
      } finally {
        jest.useRealTimers();
      }
    });

    it('a run already on the page says since when nothing newer loaded', async () => {
      jest.useFakeTimers();
      try {
        let failing = false;
        show(node, [applying], {
          [RUNS]: () => (failing ? down : [applying]),
        });
        await act(() => jest.advanceTimersByTimeAsync(50));
        failing = true;
        await act(() => jest.advanceTimersByTimeAsync(6_000));
        const section = screen.getByText('Updating acme-fleet').closest('section')!;
        expect(
          within(section).getByText(/Couldn't refresh, showing data from/),
        ).toBeInTheDocument();
        expect(screen.queryByText(en.progress.unknown)).toBeNull();
      } finally {
        jest.useRealTimers();
      }
    });
  });

  // node-control finishes a create that only failed its checks with an update, and
  // the node stays failed until that worked.
  it.each(['queued', 'running'] as const)(
    'a retry of the first deploy that runs as an update is still that deploy: %s',
    async (state) => {
      const retry = {
        ...applying,
        state,
        runId: '1c7f2d2f-8a1a-4b66-8eac-1a1a6b2d3e4f',
      };
      const node = byoNode({ state: 'failed', release: null });
      let runs: RunWithEvents[] = [run({ state: 'failed', message: 'dq is not ready' })];
      show(node, [retry, ...runs], {
        'GET /api/nodes/acme-fleet/runs': () => runs,
        'POST /api/nodes/acme-fleet/jobs': () => {
          runs = [{ ...retry, queuedAt: '2026-12-18T15:00:00Z' }, ...runs];
          return retry;
        },
      });
      fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
      const section = await card('Deploying acme-fleet');
      expect(section).toHaveTextContent(en.steps.apply);
      expect(screen.queryByText(/Updating/)).toBeNull();
      // Nothing to attend to while it goes on, and no "No details yet."
      expect(screen.queryByText(en.failed.nodeTitle)).toBeNull();
      expect(screen.queryByText(en.failed.noDetail)).toBeNull();
      expect(button('Retry')).toBeNull();
    },
  );

  it('one that failed as well offers Retry again', async () => {
    show(byoNode({ state: 'failed', release: null }), [
      { ...applying, state: 'failed', message: 'dq is not ready' },
    ]);
    expect(await screen.findByText('dq is not ready')).toBeInTheDocument();
    expect(await screen.findByText('Create failed at Apply the update')).toBeVisible();
    expect(button('Retry')).toBeEnabled();
  });

  it('offers no second check on a failed node', async () => {
    show(byoNode({ state: 'failed' }), [checking]);
    await card('Checking acme-fleet');
    expect(button('Check again')).toBeDisabled();
  });

  it('says why the node can not be deleted now', async () => {
    show(byoNode(), [applying]);
    await card('Updating acme-fleet');
    expect(button('Delete node')).toBeNull();
    expect(
      screen.getByRole('heading', { name: 'Delete node' }).closest('section'),
    ).toHaveTextContent(en.errors.busy);
  });

  it("asks nothing about the runner on DIMO's cloud", async () => {
    show(managedNode(), [{ ...applying, nodeId: 'demo-lab' }]);
    expect(await card('Updating demo-lab')).not.toHaveTextContent(en.progress.keepRunner);
  });

  it('shows the update right after the click, and the node again when it ends', async () => {
    jest.useFakeTimers();
    try {
      const node = byoNode({ availableRelease: NEWER });
      let runs: RunWithEvents[] = [];
      let served = node;
      const { fetchMock } = show(node, [applying], {
        'GET /api/nodes/acme-fleet': () => served,
        'GET /api/nodes/acme-fleet/runs': () => runs,
        'POST /api/nodes/acme-fleet/jobs': () => {
          runs = [applying];
          return {};
        },
      });
      await act(() => jest.advanceTimersByTimeAsync(50));
      expect(screen.queryByText('Updating acme-fleet')).toBeNull();
      fireEvent.click(button('Update node')!);
      await act(() => jest.advanceTimersByTimeAsync(50));
      expect(screen.getByText('Updating acme-fleet')).toBeInTheDocument();

      runs = [{ ...applying, state: 'succeeded' }];
      served = { ...node, release: NEWER };
      fetchMock.mockClear();
      await act(() => jest.advanceTimersByTimeAsync(5_100));
      expect(screen.queryByText('Updating acme-fleet')).toBeNull();
      expect(screen.getByText('2026.12.30')).toBeInTheDocument();
      expect(button('Update node')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('shows nothing once it is over', async () => {
    show(byoNode(), [{ ...applying, state: 'succeeded' }]);
    await waitFor(() => expect(button('Apply settings')).toBeEnabled());
    expect(screen.queryByText('Updating acme-fleet')).toBeNull();
  });
});
