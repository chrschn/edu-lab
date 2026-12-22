/** The daily and monthly token budget of the chat buddy, counted in the database. */
import type { RobotId } from '@edulab/protocol';
import { eq, like, sql } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import { chatUsage } from '../db/schema.js';
import type { ChatConfig } from './chat_config.js';
import type { ChatLog } from './chat_log.js';

/** The shares of the monthly budget at which admins are alerted. */
const ALERT_SHARES = [0.5, 0.8, 1];

const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);

export interface ChatUsageRecord {
  model: string;
  promptVersion: string;
  robot: RobotId;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  hasBlocks: boolean;
  hasBlockRef: boolean;
  reasked: boolean;
  droppedSnippet: boolean;
}

export class ChatBudget {
  constructor(
    private readonly db: AppDatabase,
    private readonly budget: ChatConfig['budget'],
    private readonly log: ChatLog,
    private readonly clock: () => number = Date.now,
  ) {}

  private async used(now: number): Promise<{ day: number; month: number }> {
    const day = dayOf(now);
    const [today] = await this.db
      .select({
        tokens: sql<number>`coalesce(sum(${chatUsage.inputTokens} + ${chatUsage.outputTokens}), 0)`,
      })
      .from(chatUsage)
      .where(eq(chatUsage.day, day));
    const [month] = await this.db
      .select({
        tokens: sql<number>`coalesce(sum(${chatUsage.inputTokens} + ${chatUsage.outputTokens}), 0)`,
      })
      .from(chatUsage)
      .where(like(chatUsage.day, `${day.slice(0, 7)}-%`));
    return { day: Number(today?.tokens ?? 0), month: Number(month?.tokens ?? 0) };
  }

  /** When the chat may answer again if a budget is used up, or undefined if it may now. */
  async exhausted(): Promise<'tomorrow' | 'next_month' | undefined> {
    const used = await this.used(this.clock());
    if (used.month >= this.budget.monthlyTokens) return 'next_month';
    if (used.day >= this.budget.dailyTokens) return 'tomorrow';
    return undefined;
  }

  /** Counts a request's tokens and structural flags, and alerts on monthly threshold crossings. */
  async record(usage: ChatUsageRecord): Promise<void> {
    const day = dayOf(this.clock());
    const delta = usage.inputTokens + usage.outputTokens;
    const withBlocks = usage.hasBlocks ? 1 : 0;
    const withBlockRef = usage.hasBlockRef ? 1 : 0;
    const reasked = usage.reasked ? 1 : 0;
    const droppedSnippets = usage.droppedSnippet ? 1 : 0;

    const after = await this.db.transaction(async (tx) => {
      // Serialize concurrent multi-robot updates so monthly threshold checks never skip or double-fire.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('chat_budget'))`);
      await tx
        .insert(chatUsage)
        .values({
          day,
          model: usage.model,
          promptVersion: usage.promptVersion,
          robot: usage.robot,
          requests: 1,
          inputTokens: usage.inputTokens,
          cachedInputTokens: usage.cachedInputTokens,
          outputTokens: usage.outputTokens,
          answersWithBlocks: withBlocks,
          answersWithBlockRef: withBlockRef,
          reasked,
          droppedSnippets,
        })
        .onConflictDoUpdate({
          target: [chatUsage.day, chatUsage.model, chatUsage.promptVersion, chatUsage.robot],
          set: {
            requests: sql`${chatUsage.requests} + 1`,
            inputTokens: sql`${chatUsage.inputTokens} + ${usage.inputTokens}`,
            cachedInputTokens: sql`${chatUsage.cachedInputTokens} + ${usage.cachedInputTokens}`,
            outputTokens: sql`${chatUsage.outputTokens} + ${usage.outputTokens}`,
            answersWithBlocks: sql`${chatUsage.answersWithBlocks} + ${withBlocks}`,
            answersWithBlockRef: sql`${chatUsage.answersWithBlockRef} + ${withBlockRef}`,
            reasked: sql`${chatUsage.reasked} + ${reasked}`,
            droppedSnippets: sql`${chatUsage.droppedSnippets} + ${droppedSnippets}`,
          },
        });
      const [month] = await tx
        .select({
          tokens: sql<number>`coalesce(sum(${chatUsage.inputTokens} + ${chatUsage.outputTokens}), 0)`,
        })
        .from(chatUsage)
        .where(like(chatUsage.day, `${day.slice(0, 7)}-%`));
      return Number(month?.tokens ?? 0);
    });

    const before = after - delta;
    for (const share of ALERT_SHARES) {
      const threshold = share * this.budget.monthlyTokens;
      if (before < threshold && after >= threshold) {
        this.log({ event: 'chat_budget', share, monthTokens: after });
      }
    }
  }
}
