/**
 * Prints the dev instance's recorded chat exchanges and their ratings: `chat:feedback --help`.
 * It reads a copy of the PGlite database, so it never touches the one the dev server has open.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as util from 'node:util';
import { PGlite } from '@electric-sql/pglite';
import { LocaleCodeSchema } from '@edulab/protocol';
import { drizzle as drizzleNodePg } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import pg from 'pg';
import type { ChatDebugExchange, ChatDebugFilter } from '../chat/chat_debug_store.js';
import { CHAT_DEBUG_RATINGS, ChatDebugStore } from '../chat/chat_debug_store.js';
import { CHAT_PROMPT_VERSION } from '../chat/prompt_version.js';
import type { AppDatabase } from '../db/client.js';
import * as schema from '../db/schema.js';

const USAGE = `Usage: chat:feedback [options]

  --rating <r>          ${CHAT_DEBUG_RATINGS.join('|')} (default: rated, i.e. up or down)
  --with-reason         only exchanges with a reason
  --without-reason      only exchanges without a reason
  --model <name>        only answers of this model, e.g. mistral-small-latest
  --prompt-version <v>  only answers of this prompt version; "current" is ${CHAT_PROMPT_VERSION}
  --locale <l>          only chats in this language: ${LocaleCodeSchema.options.join('|')}
  --id <uuid>           only this exchange
  --limit <n>           at most n exchanges (default: 20)
  --offset <n>          skip the first n exchanges, newest first (default: 0)
  --full                add the request, the prompt and the copied chat
  --stats               the number of exchanges per model, prompt version and locale instead
  --json                print JSON instead of text
`;

const { values: args } = util.parseArgs({
  options: {
    rating: { type: 'string' },
    'with-reason': { type: 'boolean' },
    'without-reason': { type: 'boolean' },
    model: { type: 'string' },
    'prompt-version': { type: 'string' },
    locale: { type: 'string' },
    stats: { type: 'boolean' },
    id: { type: 'string' },
    limit: { type: 'string', default: '20' },
    offset: { type: 'string', default: '0' },
    full: { type: 'boolean' },
    json: { type: 'boolean' },
    help: { type: 'boolean' },
  },
});

function fail(message: string): never {
  console.error(`${message}\n\n${USAGE}`);
  process.exit(1);
}

function count(name: string, value: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) fail(`--${name} must be a whole number.`);
  return n;
}

const isRating = (value: string): value is (typeof CHAT_DEBUG_RATINGS)[number] =>
  CHAT_DEBUG_RATINGS.some((r) => r === value);

function filterOf(): ChatDebugFilter {
  if (args['with-reason'] && args['without-reason']) {
    fail('Pass only one of --with-reason and --without-reason.');
  }
  if (args.rating !== undefined && !isRating(args.rating)) fail(`Unknown rating "${args.rating}".`);
  const locale = LocaleCodeSchema.safeParse(args.locale);
  if (args.locale !== undefined && !locale.success) fail(`Unknown locale "${args.locale}".`);
  const version = args['prompt-version'];
  return {
    rating: args.rating,
    reason: args['with-reason'] ? true : args['without-reason'] ? false : undefined,
    model: args.model,
    promptVersion: version === 'current' ? CHAT_PROMPT_VERSION : version,
    locale: locale.data,
    id: args.id,
    limit: count('limit', args.limit),
    offset: count('offset', args.offset),
  };
}

interface Connection {
  db: AppDatabase;
  close(): Promise<void>;
}

/** PostgreSQL directly; PGlite as a copy, since the dev server holds its directory open. */
async function connect(): Promise<Connection> {
  const url = process.env.DATABASE_URL || './.local-data/pgdata';
  if (url.startsWith('postgres://') || url.startsWith('postgresql://')) {
    const pool = new pg.Pool({ connectionString: url });
    return {
      db: drizzleNodePg(pool, { schema }) as unknown as AppDatabase,
      close: () => pool.end(),
    };
  }
  if (!fs.existsSync(url)) fail(`There is no database at ${path.resolve(url)}.`);
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-feedback-'));
  fs.cpSync(url, copy, { recursive: true });
  // The copy is no running server's; PostgreSQL recovers it from its write-ahead log.
  fs.rmSync(path.join(copy, 'postmaster.pid'), { force: true });
  const pglite = new PGlite(copy);
  return {
    db: drizzlePglite(pglite, { schema }),
    close: async () => {
      await pglite.close();
      fs.rmSync(copy, { recursive: true, force: true });
    },
  };
}

/** The exchange without the large fields, unless `--full`. */
function shown(row: ChatDebugExchange) {
  const { request, prompt, transcript, ...rest } = row;
  const summary = {
    ...rest,
    robot: request.configuration.robot,
    tier: request.tier,
    message: request.message,
  };
  return args.full ? { ...summary, request, prompt, transcript } : summary;
}

function text(row: ChatDebugExchange, index: number): string {
  const { request } = row;
  const facts = [
    `robot ${request.configuration.robot}`,
    `tier ${request.tier}`,
    row.cachedInputTokens
      ? `${row.inputTokens} in (${row.cachedInputTokens} cached)`
      : `${row.inputTokens} in`,
    `${row.outputTokens} out`,
    ...(row.cost === null || row.currency === null
      ? []
      : [`${row.cost.toPrecision(2)} ${row.currency}`]),
    `server ${row.latencyMs} ms`,
    ...(row.rttMs === null ? [] : [`round trip ${row.rttMs} ms`]),
    ...(row.reasked ? ['re-asked'] : []),
    ...(row.droppedSnippet ? ['dropped snippet'] : []),
  ];
  const parts = [
    `##### ${index} · ${row.id} · ${row.rating ?? 'unrated'} · ${row.createdAt.toISOString()}`,
    `Model ${row.model}, prompt version ${row.promptVersion}, locale ${row.locale}; ${facts.join(', ')}`,
    ...(row.comment === null ? [] : [`Reason: ${row.comment}`]),
    `=== Question ===\n${request.message}`,
    `=== Answer ===\n${row.answer}`,
  ];
  if (args.full) {
    parts.push(...row.prompt.map((m) => `=== Prompt: ${m.role} ===\n${m.content}`));
    parts.push(`=== Program (Blockly JSON) ===\n${JSON.stringify(request.program)}`);
    if (row.transcript !== null) parts.push(`=== Copied chat ===\n${row.transcript}`);
  }
  return parts.join('\n\n');
}

if (args.help) {
  console.log(USAGE);
  process.exit(0);
}
/** The number of exchanges per model, prompt version and locale. */
async function printStats(store: ChatDebugStore): Promise<void> {
  const stats = await store.stats();
  if (args.json) {
    console.log(JSON.stringify(stats));
    return;
  }
  console.log('model · prompt version · locale: up, down, unrated, with reason');
  for (const s of stats) {
    console.log(
      `${s.model} · ${s.promptVersion} · ${s.locale}: ${s.up}, ${s.down}, ${s.unrated}, ${s.withReason}`,
    );
  }
}

/** A chunk of the exchanges that match the filter. */
async function printExchanges(store: ChatDebugStore, filter: ChatDebugFilter): Promise<void> {
  const { total, rows } = await store.find(filter);
  const next = filter.offset + rows.length < total ? filter.offset + rows.length : undefined;
  if (args.json) {
    const page = { total, offset: filter.offset, next: next ?? null, rows: rows.map(shown) };
    console.log(JSON.stringify(page));
    return;
  }
  const range = rows.length ? `${filter.offset + 1}–${filter.offset + rows.length}` : 'none';
  const more = next === undefined ? '' : `; next: --offset ${next}`;
  console.log(`${total} matching exchanges, newest first; showing ${range}${more}\n`);
  console.log(rows.map((row, i) => text(row, filter.offset + i + 1)).join('\n\n'));
}

const filter = filterOf();
const conn = await connect();
try {
  const store = new ChatDebugStore(conn.db);
  await (args.stats ? printStats(store) : printExchanges(store, filter));
} finally {
  await conn.close();
}
