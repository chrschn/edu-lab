/** Bounded in-memory store holding non-personal answer metadata for one-time chat ratings. */
import * as crypto from 'node:crypto';
import type { ChatBlocksState, ChatUiId, RobotId } from '@edulab/protocol';

const MAX_PENDING_ANSWERS = 20_000;
const ANSWER_FEEDBACK_TTL_MS = 5 * 60_000;
const PRUNE_INTERVAL_MS = 60_000;

export interface PendingAnswerMeta {
  model: string;
  promptVersion: string;
  robot: RobotId;
  blocks: ChatBlocksState;
  hasBlockRef: boolean;
  uiRefs: readonly ChatUiId[];
  categoryRefs: readonly string[];
}

interface StoredEntry extends PendingAnswerMeta {
  expiresAt: number;
}

/** Maps ephemeral `answerId` UUIDs to rating metadata; each entry expires or is consumed once. */
export class PendingFeedbackStore {
  private readonly entries = new Map<string, StoredEntry>();
  private lastPruneAt = 0;

  remember(meta: PendingAnswerMeta, now: number): string {
    this.maybePrune(now);
    if (this.entries.size >= MAX_PENDING_ANSWERS) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    const answerId = crypto.randomUUID();
    this.entries.set(answerId, { ...meta, expiresAt: now + ANSWER_FEEDBACK_TTL_MS });
    return answerId;
  }

  consume(answerId: string, now: number): PendingAnswerMeta | undefined {
    const entry = this.entries.get(answerId);
    if (!entry) return undefined;
    this.entries.delete(answerId);
    if (entry.expiresAt <= now) return undefined;
    return entry;
  }

  private maybePrune(now: number): void {
    if (now - this.lastPruneAt < PRUNE_INTERVAL_MS) return;
    this.lastPruneAt = now;
    for (const [id, entry] of this.entries) {
      if (entry.expiresAt <= now) this.entries.delete(id);
    }
  }
}
