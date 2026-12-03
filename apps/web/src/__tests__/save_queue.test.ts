import { describe, expect, it } from 'vitest';
import type { SaveJob, SaveOutcome } from '../api/save_queue.js';
import { MAX_RETRY_MS, SaveQueue } from '../api/save_queue.js';

/** A queue whose timers run only when the test says so. */
function testQueue(random = 0.5) {
  const timers = new Map<number, { run: () => void; ms: number }>();
  let next = 1;
  const queue = new SaveQueue({
    setTimer: (run, ms) => {
      timers.set(next, { run, ms });
      return next++;
    },
    clearTimer: (timer) => timers.delete(timer),
    random: () => random,
  });
  /** Runs the one pending timer and returns its delay. */
  const fire = async (): Promise<number> => {
    const [[id, timer]] = [...timers.entries()];
    if (!timer) throw new Error('no timer');
    timers.delete(id);
    timer.run();
    await settle();
    return timer.ms;
  };
  return { queue, timers, fire };
}

/** Lets the queue's awaited jobs finish. */
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

/** A job that records its name and gives the next of `outcomes`. */
function job(log: string[], name: string, ...outcomes: SaveOutcome[]): SaveJob {
  return () => {
    log.push(name);
    return Promise.resolve(outcomes.shift() ?? { kind: 'done' });
  };
}

describe('SaveQueue', () => {
  it('backs off exponentially up to a minute, and honors the server wait', async () => {
    const { queue, fire } = testQueue();
    const log: string[] = [];
    const retries: SaveOutcome[] = Array.from({ length: 8 }, () => ({ kind: 'retry' }));
    queue.enqueue('draft', job(log, 'draft', ...retries, { kind: 'retry', afterMs: 1234 }));
    await settle();
    const delays: number[] = [];
    for (let i = 0; i < 9; i++) delays.push(await fire());
    expect(delays).toEqual([
      1000,
      2000,
      4000,
      8000,
      16000,
      32000,
      MAX_RETRY_MS,
      MAX_RETRY_MS,
      1234,
    ]);
    expect(log).toHaveLength(10);
  });

  it('jitters the delay by up to half', () => {
    expect(testQueue(0).queue.retryDelay()).toBe(500);
    expect(testQueue(0.999).queue.retryDelay()).toBe(1499);
  });

  it('sends only the latest draft queued while another is in flight', async () => {
    const { queue } = testQueue();
    const log: string[] = [];
    let release = () => {};
    queue.enqueue(
      'draft',
      () =>
        new Promise<SaveOutcome>((resolve) => {
          log.push('draft 1');
          release = () => resolve({ kind: 'done' });
        }),
    );
    queue.enqueue('draft', job(log, 'draft 2'));
    queue.enqueue('draft', job(log, 'draft 3'));
    release();
    await settle();
    expect(log).toEqual(['draft 1', 'draft 3']);
  });

  it('keeps one version: a newer one replaces a version waiting to be retried', async () => {
    const { queue, fire } = testQueue();
    const log: string[] = [];
    queue.enqueue('version', job(log, 'version 1', { kind: 'retry' }));
    await settle();
    queue.enqueue('version', job(log, 'version 2'));
    queue.enqueue('draft', job(log, 'draft'));
    await settle();
    // Both wait for the backoff, then go in turn.
    expect(log).toEqual(['version 1']);
    await fire();
    expect(log).toEqual(['version 1', 'version 2', 'draft']);
    expect(queue.busy).toBe(false);
  });

  it('sends at once on flush, and drops dropped saves', async () => {
    const { queue, timers } = testQueue();
    const log: string[] = [];
    queue.enqueue('draft', job(log, 'draft', { kind: 'retry' }, { kind: 'drop' }));
    await settle();
    expect(timers.size).toBe(1);
    queue.flush();
    await settle();
    expect(timers.size).toBe(0);
    expect(log).toEqual(['draft', 'draft']);
    expect(queue.busy).toBe(false);
  });
});
