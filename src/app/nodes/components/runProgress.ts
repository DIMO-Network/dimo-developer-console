import type { NodeCloud, RunWithEvents } from '@/types/node';
import { CREATE_STEPS, DESTROY_STEPS, UPGRADE_STEPS } from './steps';

export interface ProgressRow {
  step: string;
  status: 'done' | 'current' | 'failed' | 'upcoming';
  at: string | null;
}

export interface RunProgress {
  rows: ProgressRow[];
  // The current or failed row, counted from 1; 0 before the first step.
  index: number;
  total: number;
}

type ProgressRun = Pick<RunWithEvents, 'command' | 'state' | 'events'>;

const plannedSteps = ({ command, events }: ProgressRun, cloud: NodeCloud): string[] => {
  switch (command) {
    case 'create': {
      // Every create runs twice: first only up to the cloud resources, and
      // then its stepTotal says how many of the steps it does. An upgrade's
      // stepTotal leaves out a step it reports, so only a create is cut.
      const planned = CREATE_STEPS[cloud];
      const totals = events.flatMap(({ stepTotal }) => stepTotal ?? []);
      return planned.slice(0, Math.min(planned.length, ...totals));
    }
    case 'upgrade':
      return UPGRADE_STEPS;
    case 'destroy':
      return DESTROY_STEPS;
    default:
      return [];
  }
};

/** A run's events laid over the steps it is expected to take. */
export const runProgress = (run: ProgressRun, cloud: NodeCloud): RunProgress => {
  const rows = plannedSteps(run, cloud).map<ProgressRow>((step) => ({
    step,
    status: 'upcoming',
    at: null,
  }));
  let at = -1;

  const markDone = (count: number) =>
    rows.slice(0, count).forEach((row) => {
      if (row.status !== 'failed') row.status = 'done';
    });

  for (const event of run.events) {
    if (event.step) {
      let index = rows.findIndex(({ step }) => step === event.step);
      if (index === -1) {
        // A step this build doesn't know: it comes after the one before it.
        index = at + 1;
        rows.splice(index, 0, { step: event.step, status: 'upcoming', at: null });
      }
      markDone(index);
      rows[index].status = 'current';
      rows[index].at = event.time;
      at = index;
    }
    if (event.state === 'failed' && rows.length) {
      at = Math.max(at, 0);
      rows[at].status = 'failed';
      rows[at].at = event.time;
    }
  }
  if (run.state === 'succeeded' || run.events.at(-1)?.state === 'succeeded') {
    markDone(rows.length);
    at = rows.length - 1;
  }
  return { rows, index: at + 1, total: rows.length };
};

/** The steps a run finished before it ended, or got to the one it is at. */
export const finishedSteps = (run: ProgressRun, cloud: NodeCloud): ProgressRow[] => {
  const { rows } = runProgress(run, cloud);
  const open = rows.findIndex(({ status }) => status !== 'done');
  return open === -1 ? rows : rows.slice(0, open);
};

/**
 * A create that goes on where the run before it ended. It goes over those steps
 * again, and finds nothing to do in them: they stay done.
 */
export const continueFrom = (
  { rows, index, total }: RunProgress,
  finished: ProgressRow[],
): RunProgress => {
  const next = finished.length;
  if (index > next || next >= total) return { rows, index, total };
  return {
    rows: rows.map((row, at) => {
      if (row.status === 'failed') return row;
      if (at < next) return finished[at];
      return at === next ? { ...row, status: 'current' } : row;
    }),
    index: next + 1,
    total,
  };
};
