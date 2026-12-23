/**
 * The dev server's record of each chat exchange, with its rating and the reason for it, to find
 * out where the prompt fails. It holds the users' messages, so only a server started with `--dev`
 * creates and writes the table; it is not in the migrations and never in a production database.
 */
import type { ChatCurrency, ChatDebugFeedback, ChatRequest, LocaleCode } from '@edulab/protocol';
import { redactPersonalData } from '@edulab/protocol';
import type { SQL } from 'drizzle-orm';
import { and, count, desc, eq, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import type { AppDatabase } from '../db/client.js';
import type { ChatCompletionMessage } from './prompt_builder.js';

export const chatDebugFeedback = pgTable('chat_debug_feedback', {
  id: uuid('id').defaultRandom().primaryKey(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  /** A hash of the session ID, to tell chats apart. */
  session: text('session').notNull(),
  model: text('model').notNull(),
  promptVersion: text('prompt_version').notNull(),
  /** The language of the question and the answer. */
  locale: text('locale').$type<LocaleCode>().notNull(),
  /** The request as the web app sent it: the robot, program, tier, locale, message and history. */
  request: jsonb('request').$type<ChatRequest>().notNull(),
  /** The messages of the last model call. */
  prompt: jsonb('prompt').$type<ChatCompletionMessage[]>().notNull(),
  /** The answer as the model wrote it. */
  answer: text('answer').notNull(),
  inputTokens: integer('input_tokens').notNull(),
  /** The input tokens read from the provider's cache; null for exchanges kept before. */
  cachedInputTokens: integer('cached_input_tokens'),
  outputTokens: integer('output_tokens').notNull(),
  /** The price of the tokens at the time of the request; null for exchanges kept before. */
  cost: doublePrecision('cost'),
  currency: text('currency').$type<ChatCurrency>(),
  latencyMs: integer('latency_ms').notNull(),
  reasked: boolean('reasked').notNull(),
  droppedSnippet: boolean('dropped_snippet').notNull(),
  rating: text('rating').$type<ChatDebugFeedback['rating']>(),
  comment: text('comment'),
  /** The chat up to the answer, as the web app's debug tools copy it. */
  transcript: text('transcript'),
  rttMs: integer('rtt_ms'),
  ratedAt: timestamp('rated_at', { withTimezone: true }),
});

export type ChatDebugExchange = typeof chatDebugFeedback.$inferSelect;
export type NewChatDebugExchange = Omit<
  typeof chatDebugFeedback.$inferInsert,
  'id' | 'rating' | 'comment' | 'transcript' | 'rttMs' | 'ratedAt'
>;

export const CHAT_DEBUG_RATINGS = ['up', 'down', 'rated', 'unrated', 'all'] as const;

/** Retention windows for logged chat debug exchanges (swept daily). */
export const CHAT_DEBUG_UNRATED_DAYS = 30;
export const CHAT_DEBUG_RATED_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface ChatDebugSweepResult {
  unrated: number;
  rated: number;
}

/**
 * Deletes expired chat debug exchanges if the table exists; never creates the table, so
 * production databases remain without `chat_debug_feedback`.
 */
export async function sweepChatDebugExchanges(
  db: AppDatabase,
  now: Date = new Date(),
): Promise<ChatDebugSweepResult> {
  const exists = await db.execute<{ present: boolean }>(
    sql`SELECT to_regclass('chat_debug_feedback') IS NOT NULL AS present`,
  );
  if (!exists.rows[0]?.present) return { unrated: 0, rated: 0 };

  const unratedCutoff = new Date(now.getTime() - CHAT_DEBUG_UNRATED_DAYS * DAY_MS);
  const ratedCutoff = new Date(now.getTime() - CHAT_DEBUG_RATED_DAYS * DAY_MS);
  const unrated = await db
    .delete(chatDebugFeedback)
    .where(and(isNull(chatDebugFeedback.rating), lt(chatDebugFeedback.createdAt, unratedCutoff)))
    .returning({ id: chatDebugFeedback.id });
  const rated = await db
    .delete(chatDebugFeedback)
    .where(
      and(
        isNotNull(chatDebugFeedback.rating),
        lt(
          sql`COALESCE(${chatDebugFeedback.ratedAt}, ${chatDebugFeedback.createdAt})`,
          ratedCutoff,
        ),
      ),
    )
    .returning({ id: chatDebugFeedback.id });
  return { unrated: unrated.length, rated: rated.length };
}

export interface ChatDebugFilter {
  /** `rated` (the default) is up or down. */
  rating?: (typeof CHAT_DEBUG_RATINGS)[number];
  /** Only exchanges with a reason (true) or without one (false). */
  reason?: boolean;
  model?: string;
  promptVersion?: string;
  locale?: LocaleCode;
  id?: string;
  limit: number;
  offset: number;
}

export interface ChatDebugStats {
  model: string;
  promptVersion: string;
  locale: LocaleCode;
  up: number;
  down: number;
  unrated: number;
  withReason: number;
}

// Kept in step with the table above by hand, since drizzle-kit only generates the migrations.
const CREATE_TABLE = sql`
  CREATE TABLE IF NOT EXISTS chat_debug_feedback (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    session text NOT NULL,
    model text NOT NULL,
    prompt_version text NOT NULL,
    locale text NOT NULL,
    request jsonb NOT NULL,
    prompt jsonb NOT NULL,
    answer text NOT NULL,
    input_tokens integer NOT NULL,
    cached_input_tokens integer,
    output_tokens integer NOT NULL,
    cost double precision,
    currency text,
    latency_ms integer NOT NULL,
    reasked boolean NOT NULL,
    dropped_snippet boolean NOT NULL,
    rating text,
    comment text,
    transcript text,
    rtt_ms integer,
    rated_at timestamp with time zone
  )`;

// Columns added since the table was first created, filled in for the rows it already has.
const UPGRADE_TABLE = [
  sql`ALTER TABLE chat_debug_feedback ADD COLUMN IF NOT EXISTS locale text`,
  sql`UPDATE chat_debug_feedback SET locale = request->>'locale' WHERE locale IS NULL`,
  sql`ALTER TABLE chat_debug_feedback ALTER COLUMN locale SET NOT NULL`,
  sql`ALTER TABLE chat_debug_feedback ADD COLUMN IF NOT EXISTS cost double precision`,
  sql`ALTER TABLE chat_debug_feedback ADD COLUMN IF NOT EXISTS currency text`,
  sql`ALTER TABLE chat_debug_feedback ADD COLUMN IF NOT EXISTS cached_input_tokens integer`,
];

export class ChatDebugStore {
  private ready: Promise<unknown> | undefined;

  constructor(private readonly db: AppDatabase) {}

  /** Stores an exchange and returns its ID. */
  async record(exchange: NewChatDebugExchange): Promise<string> {
    await this.createTable();
    const [row] = await this.db
      .insert(chatDebugFeedback)
      .values(exchange)
      .returning({ id: chatDebugFeedback.id });
    if (!row) throw new Error('The chat exchange was not stored.');
    return row.id;
  }

  /** Adds the rating, the reason and the chat so far to an exchange once; false if it can't. */
  async rate(feedback: ChatDebugFeedback, now: Date): Promise<boolean> {
    await this.createTable();
    const trimmedComment = feedback.comment?.trim();
    const rows = await this.db
      .update(chatDebugFeedback)
      .set({
        rating: feedback.rating,
        comment: trimmedComment ? redactPersonalData(trimmedComment) : null,
        transcript: redactPersonalData(feedback.transcript),
        rttMs: feedback.rttMs ?? null,
        ratedAt: now,
      })
      // A rating, once stored, is final.
      .where(and(eq(chatDebugFeedback.id, feedback.exchangeId), isNull(chatDebugFeedback.rating)))
      .returning({ id: chatDebugFeedback.id });
    return rows.length > 0;
  }

  /** A page of the exchanges that match, newest first, and how many match in all. */
  async find(filter: ChatDebugFilter): Promise<{ total: number; rows: ChatDebugExchange[] }> {
    await this.createTable();
    const t = chatDebugFeedback;
    const rating = filter.rating ?? 'rated';
    const conditions: Array<SQL | undefined> = [
      rating === 'up' || rating === 'down' ? eq(t.rating, rating) : undefined,
      rating === 'rated' ? isNotNull(t.rating) : undefined,
      rating === 'unrated' ? isNull(t.rating) : undefined,
      filter.reason === undefined
        ? undefined
        : filter.reason
          ? isNotNull(t.comment)
          : isNull(t.comment),
      filter.model === undefined ? undefined : eq(t.model, filter.model),
      filter.promptVersion === undefined ? undefined : eq(t.promptVersion, filter.promptVersion),
      filter.locale === undefined ? undefined : eq(t.locale, filter.locale),
      filter.id === undefined ? undefined : eq(t.id, filter.id),
    ];
    const where = and(...conditions);
    const [counted] = await this.db.select({ total: count() }).from(t).where(where);
    const rows = await this.db
      .select()
      .from(t)
      .where(where)
      .orderBy(desc(t.createdAt), desc(t.id))
      .limit(filter.limit)
      .offset(filter.offset);
    return { total: counted?.total ?? 0, rows };
  }

  /** The number of exchanges per model, prompt version and locale, by rating and reason. */
  async stats(): Promise<ChatDebugStats[]> {
    await this.createTable();
    const t = chatDebugFeedback;
    return this.db
      .select({
        model: t.model,
        promptVersion: t.promptVersion,
        locale: t.locale,
        up: count(sql`CASE WHEN ${t.rating} = 'up' THEN 1 END`),
        down: count(sql`CASE WHEN ${t.rating} = 'down' THEN 1 END`),
        unrated: count(sql`CASE WHEN ${t.rating} IS NULL THEN 1 END`),
        withReason: count(t.comment),
      })
      .from(t)
      .groupBy(t.model, t.promptVersion, t.locale)
      .orderBy(t.model, desc(t.promptVersion), t.locale);
  }

  private createTable(): Promise<unknown> {
    this.ready ??= (async () => {
      await this.db.execute(CREATE_TABLE);
      // One statement per call, since a prepared statement can't hold several.
      for (const statement of UPGRADE_TABLE) await this.db.execute(statement);
    })();
    return this.ready;
  }
}
