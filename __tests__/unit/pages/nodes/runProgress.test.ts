import { runProgress } from '@/app/nodes/components/runProgress';
import { run } from '@/app/nodes/__fixtures__/nodes';
import type { RunEvent } from '@/types/node';

const event = (step?: string, over: Partial<RunEvent> = {}): RunEvent => ({
  state: 'running',
  step,
  time: '2026-12-18T13:21:00Z',
  ...over,
});
const statuses = (progress: ReturnType<typeof runProgress>) =>
  progress.rows.map(({ step, status }) => `${step}: ${status}`);

describe('runProgress', () => {
  it('marks earlier steps done and the reported step current', () => {
    const progress = runProgress(
      run({
        events: [
          event('cloud-dependencies', { stepIndex: 2, stepTotal: 8 }),
          event('operators', {
            stepIndex: 3,
            stepTotal: 8,
            time: '2026-12-18T13:37:00Z',
          }),
        ],
      }),
      'aws',
    );
    expect(statuses(progress).slice(0, 4)).toEqual([
      'kube-cluster: done',
      'cloud-dependencies: done',
      'operators: current',
      'infra: upcoming',
    ]);
    expect(progress.rows[2].at).toBe('2026-12-18T13:37:00Z');
    expect(progress).toMatchObject({ index: 3, total: 8 });
  });

  it('marks everything done on success', () => {
    const progress = runProgress(
      run({
        state: 'succeeded',
        events: [event('smoke'), event(undefined, { state: 'succeeded' })],
      }),
      'aws',
    );
    expect(progress.rows.every(({ status }) => status === 'done')).toBe(true);
    expect(progress).toMatchObject({ index: 8, total: 8 });
  });

  it('marks the failed step, named by its event or the last one running', () => {
    for (const step of ['certificates', undefined]) {
      const progress = runProgress(
        run({
          state: 'failed',
          events: [event('certificates'), event(step, { state: 'failed' })],
        }),
        'aws',
      );
      expect(statuses(progress)).toContain('certificates: failed');
      expect(statuses(progress)).toContain('infra: done');
      expect(progress.index).toBe(5);
    }
  });

  it('inserts an unknown step after the current one', () => {
    const progress = runProgress(
      run({ events: [event('operators'), event('warp-drive')] }),
      'aws',
    );
    expect(statuses(progress).slice(2, 5)).toEqual([
      'operators: done',
      'warp-drive: current',
      'infra: upcoming',
    ]);
    expect(progress).toMatchObject({ index: 4, total: 9 });
  });

  it('gcp full create plans 7 steps, none reached before the first event', () => {
    expect(runProgress(run(), 'gcp')).toMatchObject({ index: 0, total: 7 });
  });

  it("plans only the partial create's steps", () => {
    const aws = runProgress(
      run({
        state: 'succeeded',
        events: [
          event('kube-cluster', { stepIndex: 1, stepTotal: 2 }),
          event('cloud-dependencies', { stepIndex: 2, stepTotal: 2 }),
          event(undefined, { state: 'succeeded' }),
        ],
      }),
      'aws',
    );
    expect(statuses(aws)).toEqual(['kube-cluster: done', 'cloud-dependencies: done']);
    expect(aws).toMatchObject({ index: 2, total: 2 });
    const gcp = runProgress(
      run({ events: [event('cloud-dependencies', { stepTotal: 1 })] }),
      'gcp',
    );
    expect(statuses(gcp)).toEqual(['cloud-dependencies: current']);
  });

  it('upgrade shows all its steps and is never sliced', () => {
    const progress = runProgress(
      run({
        command: 'upgrade',
        events: ['snapshot', 'refresh', 'apply'].map((step) =>
          event(step, { stepTotal: 4 }),
        ),
      }),
      'aws',
    );
    expect(progress.rows).toHaveLength(5);
    expect(progress.rows[2]).toMatchObject({ step: 'apply', status: 'current' });
    expect(progress).toMatchObject({ index: 3, total: 5 });
  });

  it('shows only the steps a verify reports', () => {
    expect(
      statuses(runProgress(run({ command: 'verify', events: [event('verify')] }), 'aws')),
    ).toEqual(['verify: current']);
  });
});
