/** The daily and monthly token budget of the chat buddy, counted in the database. */
import { eq, like, sql } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import { chatUsage } from '../db/schema.js';
import type { ChatConfig } from './chat_config.js';
import type { ChatLog } from './chat_log.js';

/** The shares of the monthly budget at which admins are alerted. */
const ALERT_SHARES = [0.5, 0.8, 1];

const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);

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
      .select({ tokens: sql<number>`${chatUsage.inputTokens} + ${chatUsage.outputTokens}` })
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

  /** Counts a request's tokens, and alerts when the month's use crosses an alert share. */
  async record(inputTokens: number, outputTokens: number): Promise<void> {
    const now = this.clock();
    const day = dayOf(now);
    const delta = inputTokens + outputTokens;
    const [upserted] = await this.db
      .insert(chatUsage)
      .values({ day, inputTokens, outputTokens, requests: 1 })
      .onConflictDoUpdate({
        target: chatUsage.day,
        set: {
          inputTokens: sql`${chatUsage.inputTokens} + ${inputTokens}`,
          outputTokens: sql`${chatUsage.outputTokens} + ${outputTokens}`,
          requests: sql`${chatUsage.requests} + 1`,
        },
      })
      .returning({
        inputTokens: chatUsage.inputTokens,
        outputTokens: chatUsage.outputTokens,
      });
    const todayAfter = Number(upserted?.inputTokens ?? 0) + Number(upserted?.outputTokens ?? 0);
    const [priorMonth] = await this.db
      .select({
        tokens: sql<number>`coalesce(sum(${chatUsage.inputTokens} + ${chatUsage.outputTokens}), 0)`,
      })
      .from(chatUsage)
      .where(sql`${chatUsage.day} LIKE ${`${day.slice(0, 7)}-%`} AND ${chatUsage.day} <> ${day}`);
    const after = todayAfter + Number(priorMonth?.tokens ?? 0);
    const before = after - delta;
    for (const share of ALERT_SHARES) {
      const threshold = share * this.budget.monthlyTokens;
      if (before < threshold && after >= threshold) {
        this.log({ event: 'chat_budget', share, monthTokens: after });
      }
    }
  }
}
