import type { Node, NodeState, Run } from '@/types/node';

const WAITING_MS = 5_000;
const SLOW_MS = 30_000;
const STEADY_MS = 60_000;

// How often a node is asked for again: often while something is about to
// change, rarely once it runs, never once it is gone.
const NODE_POLL_MS: Record<NodeState, number | false> = {
  'pending-records': WAITING_MS,
  'pending-connect': WAITING_MS,
  'deploying': WAITING_MS,
  'destroying': WAITING_MS,
  'needs-connection-update': SLOW_MS,
  'failed': SLOW_MS,
  'running': STEADY_MS,
  'disconnected': STEADY_MS,
  'retired': false,
};

export const nodePollMs = (state: NodeState | undefined): number | false =>
  state !== undefined && Object.hasOwn(NODE_POLL_MS, state)
    ? NODE_POLL_MS[state]
    : SLOW_MS;

const RUN_MS = 3_000;

/** A run until it is over; one that didn't load yet too, or it never would. */
export const runPollMs = (run: Pick<Run, 'state'> | undefined): number | false =>
  !run || run.state === 'queued' || run.state === 'running' ? RUN_MS : false;

/** The pace after this many failed refreshes in a row: the first one costs nothing. */
export const backoffMs = (ms: number, failures: number): number =>
  failures < 2 ? ms : Math.max(ms, Math.min(ms * 2 ** (failures - 1), STEADY_MS));

/**
 * The run that is going on now, or waits to start, whoever asked for it. A node
 * has one at most, and node-control doesn't change the node's state for it.
 */
export const activeRun = (runs: Run[] | undefined): Run | undefined =>
  runs?.find(({ state }) => state === 'queued' || state === 'running');

/**
 * An update on a node whose first deploy never finished: node-control runs one
 * when only the checks of that deploy failed. To the owner it is still the deploy.
 */
export const finishesCreate = (
  node: Pick<Node, 'release'>,
  run: Pick<Run, 'command'>,
): boolean => run.command === 'upgrade' && !node.release;

/**
 * The newest run someone asked for. node-control also lists the checks it runs
 * by itself (drift, preview); one of those must never hide a failed create or
 * show as a failure of its own.
 */
export const ownerRun = (runs: Run[] | undefined): Run | undefined =>
  runs
    ?.filter((run) => run.command !== 'drift' && run.command !== 'preview')
    .reduce<Run | undefined>(
      (newest, run) =>
        !newest || Date.parse(run.queuedAt) > Date.parse(newest.queuedAt) ? run : newest,
      undefined,
    );
