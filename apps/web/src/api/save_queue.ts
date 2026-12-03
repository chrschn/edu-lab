/**
 * Sends saves one at a time, with exponential backoff when the server is busy or unreachable.
 * Each kind of save has one pending slot: a newer save replaces one not yet sent.
 */

/** What became of a save: done, to be tried again (after the server's wait), or given up. */
export type SaveOutcome = { kind: 'done' } | { kind: 'retry'; afterMs?: number } | { kind: 'drop' };

/** The kinds of saves: the program's draft, and versions of it. */
export type SaveKind = 'draft' | 'version';

export type SaveJob = () => Promise<SaveOutcome>;

/** The state the queue reports: idle, sending, or waiting to retry. */
export type QueueStatus = 'idle' | 'busy' | 'retrying';

export const FIRST_RETRY_MS = 1000;
export const MAX_RETRY_MS = 60_000;

export interface SaveQueueOptions {
  onStatus?: (status: QueueStatus) => void;
  /** Schedules a retry; replaceable in tests. */
  setTimer?: (run: () => void, ms: number) => number;
  clearTimer?: (timer: number) => void;
  /** A number in [0, 1), for jitter. */
  random?: () => number;
}

export class SaveQueue {
  private readonly pending = new Map<SaveKind, SaveJob>();
  private running = false;
  private attempt = 0;
  private timer: number | null = null;
  private readonly setTimer: (run: () => void, ms: number) => number;
  private readonly clearTimer: (timer: number) => void;
  private readonly random: () => number;

  constructor(private readonly options: SaveQueueOptions = {}) {
    this.setTimer = options.setTimer ?? ((run, ms) => window.setTimeout(run, ms));
    this.clearTimer = options.clearTimer ?? ((timer) => window.clearTimeout(timer));
    this.random = options.random ?? Math.random;
  }

  /** Queues a save, dropping a pending one of the same kind. */
  enqueue(kind: SaveKind, job: SaveJob): void {
    this.pending.set(kind, job);
    if (!this.running && this.timer === null) void this.drain();
  }

  /** Whether a save is waiting or being sent. */
  get busy(): boolean {
    return this.running || this.pending.size > 0;
  }

  /** Sends the pending saves now, without waiting for a retry's backoff. */
  flush(): void {
    if (this.timer !== null) {
      this.clearTimer(this.timer);
      this.timer = null;
    }
    if (!this.running) void this.drain();
  }

  /** Forgets all pending saves, e.g. when another program opens. */
  clear(): void {
    this.pending.clear();
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
    this.attempt = 0;
    this.options.onStatus?.('idle');
  }

  /** The wait before the next retry: the server's, or doubling from 1 s up to 60 s, ±50 %. */
  retryDelay(afterMs?: number): number {
    if (afterMs !== undefined) return afterMs;
    const base = Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** this.attempt);
    return Math.round(base * (0.5 + this.random()));
  }

  private async drain(): Promise<void> {
    this.running = true;
    this.options.onStatus?.('busy');
    for (;;) {
      const next = this.pending.entries().next();
      if (next.done) break;
      const [kind, job] = next.value;
      this.pending.delete(kind);
      let outcome: SaveOutcome;
      try {
        outcome = await job();
      } catch {
        outcome = { kind: 'retry' };
      }
      if (outcome.kind !== 'retry') {
        this.attempt = 0;
        continue;
      }
      // A newer save of the same kind, queued meanwhile, replaces this one.
      if (!this.pending.has(kind)) this.pending.set(kind, job);
      const delay = this.retryDelay(outcome.afterMs);
      this.attempt++;
      this.running = false;
      this.options.onStatus?.('retrying');
      this.timer = this.setTimer(() => {
        this.timer = null;
        void this.drain();
      }, delay);
      return;
    }
    this.running = false;
    this.options.onStatus?.('idle');
  }
}
