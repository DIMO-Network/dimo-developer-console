import type { NodeState, Run } from '@/types/node';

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

export const runPollMs = (run: Pick<Run, 'state'> | undefined): number | false =>
  run?.state === 'queued' || run?.state === 'running' ? 3_000 : false;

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
