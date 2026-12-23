import type { NodeState, Run, RunState } from '@/types/node';
import { backoffMs, nodePollMs, ownerRun, runPollMs } from '@/utils/nodePolling';

const NODE_MS: Record<NodeState, number | false> = {
  'pending-records': 5000,
  'pending-connect': 5000,
  'deploying': 5000,
  'destroying': 5000,
  'needs-connection-update': 30000,
  'failed': 30000,
  'running': 60000,
  'disconnected': 60000,
  'retired': false,
};
const RUN_MS: Record<RunState, number | false> = {
  queued: 3000,
  running: 3000,
  succeeded: false,
  failed: false,
  refused: false,
};

describe('polling', () => {
  it.each(Object.entries(NODE_MS))('a %s node every %s ms', (state, ms) => {
    expect(nodePollMs(state as NodeState)).toBe(ms);
  });
  it.each(['brand-new-state', 'constructor', undefined])(
    'an unknown state (%s) every 30 seconds',
    (state) => expect(nodePollMs(state as NodeState)).toBe(30000),
  );
  it.each(Object.entries(RUN_MS))('a %s run every %s ms', (state, ms) => {
    expect(runPollMs({ state: state as RunState })).toBe(ms);
  });
  it('keeps asking for a run that did not load', () => {
    expect(runPollMs(undefined)).toBe(3000);
  });
  it.each([
    [0, 5_000],
    [1, 5_000],
    [2, 10_000],
    [3, 20_000],
    [4, 40_000],
    [5, 60_000],
    [500, 60_000],
  ])('after %s failures in a row, 5 seconds become %s ms', (failures, ms) => {
    expect(backoffMs(5_000, failures)).toBe(ms);
  });
  it('never asks more often than when all is well', () => {
    expect(backoffMs(90_000, 9)).toBe(90_000);
  });
});

describe('ownerRun', () => {
  const run = (command: Run['command'], queuedAt: string, state: RunState = 'failed') =>
    ({ runId: `${command}-${queuedAt}`, command, queuedAt, state }) as Run;

  it('is the newest run, whatever the order', () => {
    const older = run('create', '2026-12-18T10:00:00Z');
    const newer = run('upgrade', '2026-12-19T10:00:00Z');
    expect(ownerRun([older, newer])).toBe(newer);
    expect(ownerRun([newer, older])).toBe(newer);
  });

  it('skips a newer failed drift and a preview', () => {
    const create = run('create', '2026-12-18T10:00:00Z');
    expect(
      ownerRun([
        run('drift', '2026-12-20T10:00:00Z'),
        run('preview', '2026-12-19T10:00:00Z', 'succeeded'),
        create,
      ]),
    ).toBe(create);
  });

  it('is undefined with nothing the owner asked for', () => {
    expect(ownerRun(undefined)).toBeUndefined();
    expect(ownerRun([])).toBeUndefined();
    expect(ownerRun([run('drift', '2026-12-20T10:00:00Z')])).toBeUndefined();
  });
});
