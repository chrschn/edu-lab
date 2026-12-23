import * as crypto from 'node:crypto';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { ChatRequest, ChatResponse } from '@edulab/protocol';
import { ChatRequestSchema } from '@edulab/protocol';
import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatCompletionMessage } from '../chat/prompt_builder.js';
import type { ChatConfig, ChatModel, ModelPrice } from '../index.js';
import {
  ChatConfigSchema,
  commandLineArgument,
  modelConfig,
  tokenCost,
} from '../chat/chat_config.js';
import {
  buildFastifyApp,
  chatDslErrors,
  chatFeedback,
  chatFeedbackRefs,
  ChatModelError,
  ChatService,
  chatUsage,
  createDatabaseClient,
  OpenAiCompatibleModel,
  parseTrustProxy,
} from '../index.js';
import type { ChatDebugFilter } from '../chat/chat_debug_store.js';
import {
  CHAT_DEBUG_RATED_DAYS,
  CHAT_DEBUG_UNRATED_DAYS,
  ChatDebugStore,
  sweepChatDebugExchanges,
} from '../chat/chat_debug_store.js';
import type { ChatLogEntry } from '../chat/chat_log.js';
import { CHAT_PROMPT_VERSION } from '../chat/prompt_version.js';
import { ChatBudget } from '../chat/budget.js';
import { ChatRateLimiter, networkOf } from '../chat/rate_limiter.js';

const CONFIG: ChatConfig = {
  enabled: true,
  access: 'anonymous',
  debug: false,
  productionUrl: 'https://lab.example.org',
  chatModel: 'test/test-model',
  judgeModel: 'none',
  providers: {
    test: {
      baseUrl: 'https://llm.example.eu/v1',
      apiKeyEnv: 'TEST_KEY',
      currency: 'EUR',
      timeoutMs: 1000,
      temperature: 0.3,
      configs: {
        'test-model': {
          model: 'test-api-model',
          maxOutputTokens: 800,
          inputCostPerMillion: 0.1,
          outputCostPerMillion: 0.3,
        },
      },
    },
  },
  historyTokenBudget: 2000,
  limits: { session: { perMinute: 2, perHour: 10 }, ip: { perMinute: 30, perHour: 300 } },
  budget: { dailyTokens: 1_000_000, monthlyTokens: 10_000_000 },
};

const PRICE: ModelPrice = { currency: 'EUR', inputCostPerMillion: 0.1, outputCostPerMillion: 0.3 };

/** A model that gives the answers in turn and remembers what it was sent. */
class StubModel implements ChatModel {
  readonly name = 'test-model';
  readonly calls: ChatCompletionMessage[][] = [];

  constructor(
    private readonly answers: string[],
    private readonly tokens: { input: number; output: number; cached?: number } = {
      input: 1000,
      output: 100,
    },
    readonly price: ModelPrice = PRICE,
  ) {}

  complete(messages: readonly ChatCompletionMessage[]) {
    this.calls.push([...messages]);
    const text = this.answers[Math.min(this.calls.length - 1, this.answers.length - 1)] ?? '';
    return Promise.resolve({
      text,
      inputTokens: this.tokens.input,
      ...(this.tokens.cached !== undefined && { cachedInputTokens: this.tokens.cached }),
      outputTokens: this.tokens.output,
    });
  }
}

function request(message = 'Wie fahre ich vorwärts?'): ChatRequest {
  const manifest = getRequiredPlatformManifest('ev3dev');
  return ChatRequestSchema.parse({
    sessionId: 'session-1',
    configuration: manifest.presetConfigurations[0]?.configuration,
    program: {
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'robControls_start',
            id: 'start',
            next: { block: { type: 'robActions_motorDiff_stop', id: 'stop' } },
          },
        ],
      },
    },
    tier: 'beginner',
    locale: 'de',
    message,
  });
}

async function service(
  model: ChatModel,
  config: ChatConfig = CONFIG,
  clock: () => number = () => Date.UTC(2026, 10, 26, 12),
  debug = false,
) {
  const conn = await createDatabaseClient('memory://');
  const log: ChatLogEntry[] = [];
  return {
    chat: new ChatService({ config, model, db: conn.db, log: (e) => log.push(e), clock, debug }),
    log,
    conn,
  };
}

const segmentsOf = (response: ChatResponse) =>
  response.kind === 'answer' ? response.segments : [];

describe('chat service', () => {
  it('answers with text, draggable blocks, UI and block references', async () => {
    const model = new StubModel([
      'Schau dir [[block:2]] an. Dann so:\n```blocks\nmotorDiff_on(POWER: 50)\n```\nTeile es mit [[ui:share_program]] [[ui:launch_rocket]] oder [[toolbox_search]].',
    ]);
    const { chat, conn } = await service(model);
    const response = await chat.answer(request(), '192.0.2.1');
    expect(segmentsOf(response)).toEqual([
      { kind: 'text', text: 'Schau dir ' },
      { kind: 'block_ref', ref: 2, blockId: 'stop' },
      { kind: 'text', text: ' an. Dann so:\n' },
      {
        kind: 'blocks',
        blocks: [
          {
            type: 'robActions_motorDiff_on',
            fields: { DIRECTION: 'FOREWARD' },
            inputs: { POWER: { shadow: { type: 'math_number', fields: { NUM: 50 } } } },
          },
        ],
        declarations: [],
      },
      { kind: 'text', text: '\nTeile es mit ' },
      { kind: 'ui', id: 'share_program' },
      // An unknown element is only named; one without "ui:" still counts.
      { kind: 'text', text: ' launch_rocket oder ' },
      { kind: 'ui', id: 'toolbox_search' },
      { kind: 'text', text: '.' },
    ]);
    await conn.close();
  });

  it('keeps other code fences whole, with their references as plain text', async () => {
    const model = new StubModel([
      'Python:\n```python\nmove() # [[block:2]] [[ui:share_program]]\n```\nDone.',
    ]);
    const { chat, conn } = await service(model);
    const response = await chat.answer(request(), '192.0.2.1');
    expect(segmentsOf(response)).toEqual([
      {
        kind: 'text',
        text: 'Python:\n```python\nmove() # #2 share_program\n```\nDone.',
      },
    ]);
    await conn.close();
  });

  it('answers with toolbox categories from the block list', async () => {
    const model = new StubModel([
      'In [[cat:ACTION]] or [[cat:ACTION/DRIVE]], not [[cat:SPACESHIP]]; `[[cat:CONTROL]]`\n```python\n# [[cat:ACTION]]\n```',
    ]);
    const { chat, conn } = await service(model);
    const beginner = await chat.answer(request(), '192.0.2.1');
    const expert = await chat.answer({ ...request(), tier: 'expert' }, '192.0.2.1');
    expect(segmentsOf(beginner)).toEqual([
      { kind: 'text', text: 'In ' },
      { kind: 'category', category: 'ACTION' },
      // The beginner tier has no subcategories, so its category stands in.
      { kind: 'text', text: ' or ' },
      { kind: 'category', category: 'ACTION' },
      { kind: 'text', text: ', not SPACESHIP; `' },
      { kind: 'category', category: 'CONTROL' },
      { kind: 'text', text: '`\n```python\n# Aktion\n```' },
    ]);
    expect(segmentsOf(expert)).toContainEqual({
      kind: 'category',
      category: 'ACTION',
      subcategory: 'DRIVE',
    });
    await conn.close();
  });

  it('lists the blocks and fills in their defaults in the language of the request', async () => {
    const model = new StubModel(['```blocks\ndisplay_text\n```']);
    const { chat, conn } = await service(model);
    const response = await chat.answer(request(), '192.0.2.1');
    expect(model.calls[0]?.[0]?.content).toContain(
      'display_text(OUT: any = "Hallo", COL: Number = 0, ROW: Number = 0)',
    );
    expect(JSON.stringify(segmentsOf(response))).toContain('"TEXT":"Hallo"');
    await conn.close();
  });

  it('asks the model once more for unreadable blocks, then drops them', async () => {
    const model = new StubModel(['```blocks\nfly_away()\n```', 'Nochmal:\n```blocks\nfly()\n```']);
    const { chat, log, conn } = await service(model);
    const response = await chat.answer(request(), '192.0.2.1');
    expect(model.calls).toHaveLength(2);
    expect(model.calls[1]?.at(-1)?.content).toContain('Unknown block "fly_away"');
    expect(response).toMatchObject({ kind: 'answer', droppedSnippet: true });
    expect(segmentsOf(response)).toEqual([{ kind: 'text', text: 'Nochmal:\n' }]);
    expect(log[0]).toMatchObject({ reasked: true, inputTokens: 2000, outputTokens: 200 });
    expect(log[0]).toMatchObject({
      currency: 'EUR',
      cost: tokenCost(PRICE, { inputTokens: 2000, cachedInputTokens: 0, outputTokens: 200 }),
    });
    // Without debug, the answer carries no prompt.
    expect(response).not.toHaveProperty('debug');
    await conn.close();
  });

  it('adds up the cache hits of all calls and prices them lower', async () => {
    const price = { ...PRICE, cachedInputCostPerMillion: 0.02 };
    const tokens = { input: 1000, output: 100, cached: 600 };
    const model = new StubModel(['```blocks\nfly_away()\n```', 'Gut.'], tokens, price);
    const { chat, log, conn } = await service(model);
    await chat.answer(request(), '192.0.2.1');
    const usage = { inputTokens: 2000, cachedInputTokens: 1200, outputTokens: 200 };
    expect(log[0]).toMatchObject({ ...usage, cost: tokenCost(price, usage) });
    expect(tokenCost(price, usage)).toBeLessThan(tokenCost(PRICE, usage));
    await conn.close();
  });

  it('adds the prompt of the last call and all tokens to the answer in debug mode', async () => {
    const model = new StubModel(['```blocks\nfly_away()\n```', 'Gut.']);
    const { chat, conn } = await service(model, CONFIG, undefined, true);
    const response = await chat.answer(request(), '192.0.2.1');
    expect(response).toMatchObject({
      kind: 'answer',
      debug: {
        model: 'test-model',
        messages: model.calls[1],
        inputTokens: 2000,
        outputTokens: 200,
        cost: tokenCost(PRICE, { inputTokens: 2000, cachedInputTokens: 0, outputTokens: 200 }),
        currency: 'EUR',
        reasked: true,
      },
    });
    await conn.close();
  });

  it('keeps each exchange in debug mode and adds the rating with its reason', async () => {
    const model = new StubModel(['Gut.']);
    const { chat, conn } = await service(model, CONFIG, undefined, true);
    const response = await chat.answer(request(), '192.0.2.1');
    const exchangeId = response.kind === 'answer' ? response.debug?.exchangeId : undefined;
    if (!exchangeId) throw new Error('no exchange ID');
    const store = new ChatDebugStore(conn.db);
    const find = async (filter: Partial<ChatDebugFilter> = {}) =>
      (await store.find({ limit: 10, offset: 0, ...filter })).rows;
    // Only rated exchanges are listed by default.
    expect(await find()).toEqual([]);
    expect(await find({ rating: 'unrated' })).toMatchObject([{ id: exchangeId }]);
    const feedback = {
      exchangeId,
      rating: 'down',
      comment: ' Too short. ',
      transcript: '=== User ===\nWie fahre ich vorwärts?\n\n=== Eddi ===\nGut.',
      rttMs: 1200,
    } as const;
    expect(await chat.rateExchange(feedback)).toBe(true);
    expect(await find({ rating: 'down', reason: true })).toMatchObject([
      {
        id: exchangeId,
        model: 'test-model',
        request: { message: 'Wie fahre ich vorwärts?' },
        prompt: model.calls[0],
        answer: 'Gut.',
        inputTokens: 1000,
        cost: tokenCost(PRICE, { inputTokens: 1000, cachedInputTokens: 0, outputTokens: 100 }),
        currency: 'EUR',
        rating: 'down',
        comment: 'Too short.',
        transcript: feedback.transcript,
        rttMs: 1200,
      },
    ]);
    // A stored rating is final.
    expect(await chat.rateExchange({ ...feedback, rating: 'up' })).toBe(false);
    expect(await find()).toMatchObject([{ rating: 'down' }]);
    expect(await find({ rating: 'up' })).toEqual([]);
    expect(await find({ reason: false })).toEqual([]);
    expect(await find({ model: 'test-model' })).toHaveLength(1);
    expect(await find({ model: 'other-model' })).toEqual([]);
    expect(await find({ locale: 'de' })).toMatchObject([{ locale: 'de' }]);
    expect(await find({ locale: 'en' })).toEqual([]);
    expect(await store.stats()).toEqual([
      {
        model: 'test-model',
        promptVersion: CHAT_PROMPT_VERSION,
        locale: 'de',
        up: 0,
        down: 1,
        unrated: 0,
        withReason: 1,
      },
    ]);
    expect(await chat.rateExchange({ ...feedback, exchangeId: crypto.randomUUID() })).toBe(false);
    await conn.close();
  });

  it('pages through the kept exchanges, newest first', async () => {
    let now = Date.UTC(2026, 10, 26, 12);
    const { chat, conn } = await service(new StubModel(['Gut.']), CONFIG, () => now, true);
    for (const message of ['Eins', 'Zwei', 'Drei']) {
      await chat.answer(request(message), '192.0.2.1');
      // The rate limit allows two messages per minute.
      now += 60_000;
    }
    const store = new ChatDebugStore(conn.db);
    const page = await store.find({ rating: 'all', limit: 2, offset: 1 });
    expect(page.total).toBe(3);
    expect(page.rows.map((r) => r.request.message)).toEqual(['Zwei', 'Eins']);
    await conn.close();
  });

  it('adds the locale to a table kept from before it had one', async () => {
    const conn = await createDatabaseClient('memory://');
    await conn.db.execute(sql`
      CREATE TABLE chat_debug_feedback (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        created_at timestamp with time zone DEFAULT now() NOT NULL,
        session text NOT NULL, model text NOT NULL, prompt_version text NOT NULL,
        request jsonb NOT NULL, prompt jsonb NOT NULL, answer text NOT NULL,
        input_tokens integer NOT NULL, output_tokens integer NOT NULL,
        latency_ms integer NOT NULL, reasked boolean NOT NULL, dropped_snippet boolean NOT NULL,
        rating text, comment text, transcript text, rtt_ms integer,
        rated_at timestamp with time zone
      )`);
    await conn.db.execute(sql`
      INSERT INTO chat_debug_feedback (session, model, prompt_version, request, prompt, answer,
        input_tokens, output_tokens, latency_ms, reasked, dropped_snippet)
      VALUES ('s', 'm', 'v', ${JSON.stringify(request())}::jsonb, '[]', 'Gut.', 0, 0, 0, false,
        false)`);
    const page = await new ChatDebugStore(conn.db).find({ rating: 'all', limit: 10, offset: 0 });
    expect(page.rows).toMatchObject([{ locale: 'de' }]);
    await conn.close();
  });

  it('keeps no exchanges and offers no debug routes without debug mode', async () => {
    const { chat, conn } = await service(new StubModel(['Gut.']));
    await chat.answer(request(), '192.0.2.1');
    const rows = await conn.db.execute(
      sql`SELECT to_regclass('chat_debug_feedback') IS NULL AS missing`,
    );
    expect(rows.rows).toEqual([{ missing: true }]);
    const app = await buildFastifyApp({ db: conn.db, chat });
    const me = await app.inject({ method: 'GET', url: '/api/account/me' });
    expect(me.json<unknown>()).not.toHaveProperty('chatDebug');
    const init = await app.inject({ method: 'GET', url: '/api/init' });
    expect(init.json<{ chat: unknown }>().chat).toMatchObject({ enabled: true, debug: false });
    const reply = await app.inject({
      method: 'POST',
      url: '/api/chat/debug/feedback',
      headers: { origin: 'http://localhost:80' },
      payload: { exchangeId: crypto.randomUUID(), rating: 'up', transcript: '' },
    });
    expect(reply.body).toContain('not found');
    await app.close();
    await conn.close();
  });

  it('defaults chat debug off and validates productionUrl scheme', () => {
    const { debug: _d, productionUrl: _p, ...minimal } = CONFIG;
    expect(ChatConfigSchema.parse(minimal)).toMatchObject({
      debug: false,
      productionUrl: 'https://lab.example.org',
    });
    expect(
      ChatConfigSchema.safeParse({ ...minimal, debug: true, productionUrl: 'javascript:alert(1)' })
        .success,
    ).toBe(false);
    expect(
      ChatConfigSchema.parse({
        ...minimal,
        debug: true,
        productionUrl: 'https://prod.example.org',
      }),
    ).toMatchObject({ debug: true, productionUrl: 'https://prod.example.org' });
  });

  it('advertises debug metadata, requires debugConsent, and throttles debug feedback', async () => {
    const { chat, conn } = await service(
      new StubModel(['Gut.']),
      { ...CONFIG, debug: true, productionUrl: 'https://prod.example.org' },
      undefined,
      true,
    );
    const app = await buildFastifyApp({ db: conn.db, chat });
    const me = await app.inject({ method: 'GET', url: '/api/account/me' });
    expect(me.json<unknown>()).toMatchObject({
      chatDebug: true,
      productionUrl: 'https://prod.example.org',
    });
    const init = await app.inject({ method: 'GET', url: '/api/init' });
    expect(init.json<{ chat: unknown }>().chat).toMatchObject({
      enabled: true,
      access: 'anonymous',
      debug: true,
      productionUrl: 'https://prod.example.org',
    });

    const denied = await app.inject({
      method: 'POST',
      url: '/api/chat',
      headers: { origin: 'http://localhost:80' },
      payload: request(),
    });
    expect(denied.statusCode).toBe(400);

    const allowed = await app.inject({
      method: 'POST',
      url: '/api/chat',
      headers: { origin: 'http://localhost:80' },
      payload: { ...request(), debugConsent: true },
    });
    expect(allowed.statusCode).toBe(200);
    expect(allowed.json<unknown>()).toMatchObject({
      kind: 'answer',
      debug: { model: 'test-model' },
    });

    const statuses: number[] = [];
    for (let i = 0; i < 13; i++) {
      const fb = await app.inject({
        method: 'POST',
        url: '/api/chat/debug/feedback',
        headers: { origin: 'http://localhost:80' },
        payload: { exchangeId: crypto.randomUUID(), rating: 'up', transcript: '' },
      });
      statuses.push(fb.statusCode);
    }
    expect(statuses.slice(0, 12).every((s) => s === 404)).toBe(true);
    expect(statuses[12]).toBe(429);
    await app.close();
    await conn.close();
  });

  it('redacts personal data before storing debug exchanges and feedback', async () => {
    const model = new StubModel(['Gut.']);
    const { chat, conn } = await service(model, { ...CONFIG, debug: true }, undefined, true);
    const req = request('Mail me at anna@example.org or call +49 30 1234567');
    req.history = [{ role: 'user', text: 'I live at Baker Street 221' }];
    const response = await chat.answer(req, '192.0.2.1');
    const exchangeId = response.kind === 'answer' ? response.debug?.exchangeId : undefined;
    if (!exchangeId) throw new Error('no exchange ID');

    await chat.rateExchange({
      exchangeId,
      rating: 'down',
      comment: 'Sent anna@example.org by mistake',
      transcript: '=== User ===\nanna@example.org at Lindenstraße 12',
    });
    const [row] = (await new ChatDebugStore(conn.db).find({ rating: 'all', limit: 1, offset: 0 }))
      .rows;
    expect(row?.request.message).toBe('Mail me at […] or call […]');
    expect(row?.request.history[0]?.text).toBe('I live at […]');
    expect(row?.comment).toBe('Sent […] by mistake');
    expect(row?.transcript).toBe('=== User ===\n[…] at […]');
    await conn.close();
  });

  it('sweeps expired debug exchanges without creating the table in production', async () => {
    const emptyConn = await createDatabaseClient('memory://');
    expect(await sweepChatDebugExchanges(emptyConn.db)).toEqual({ unrated: 0, rated: 0 });
    const missing = await emptyConn.db.execute(
      sql`SELECT to_regclass('chat_debug_feedback') IS NULL AS missing`,
    );
    expect(missing.rows).toEqual([{ missing: true }]);
    await emptyConn.close();

    const dayMs = 24 * 60 * 60 * 1000;
    const base = Date.UTC(2026, 0, 1, 12);
    let now = base;
    const { chat, conn } = await service(new StubModel(['Gut.']), CONFIG, () => now, true);
    const ids: string[] = [];
    for (const message of ['old-unrated', 'fresh-unrated', 'old-rated', 'fresh-rated']) {
      const res = await chat.answer(request(message), '192.0.2.1');
      if (res.kind !== 'answer' || !res.debug) throw new Error('no debug exchange');
      ids.push(res.debug.exchangeId);
      now += 60_000;
    }
    const store = new ChatDebugStore(conn.db);
    await store.rate({ exchangeId: ids[2], rating: 'up', transcript: 't' }, new Date(base + dayMs));
    await store.rate(
      { exchangeId: ids[3], rating: 'down', transcript: 't' },
      new Date(base + 80 * dayMs),
    );

    const sweepAt = new Date(base + 100 * dayMs);
    expect(
      await sweepChatDebugExchanges(
        conn.db,
        new Date(base + (CHAT_DEBUG_UNRATED_DAYS - 1) * dayMs),
      ),
    ).toEqual({ unrated: 0, rated: 0 });
    await conn.db.execute(
      sql`UPDATE chat_debug_feedback SET created_at = ${new Date(
        sweepAt.getTime() - (CHAT_DEBUG_UNRATED_DAYS - 1) * dayMs,
      )} WHERE id = ${ids[1]}`,
    );
    expect(await sweepChatDebugExchanges(conn.db, sweepAt)).toEqual({ unrated: 1, rated: 1 });
    expect(CHAT_DEBUG_RATED_DAYS).toBe(90);
    const remaining = (await store.find({ rating: 'all', limit: 10, offset: 0 })).rows.map(
      (r) => r.id,
    );
    expect(remaining.sort()).toEqual([ids[1], ids[3]].sort());
    await conn.close();
  });

  it('reads calls and variables that another snippet of the answer defines', async () => {
    const model = new StubModel([
      '```blocks\ncall square()\n$n = 2\n```\nDazu:\n```blocks\nvar $n: Number = 1\ndef square():\n  motorDiff_stop\n```',
    ]);
    const { chat, conn } = await service(model);
    const response = await chat.answer(request(), '192.0.2.1');
    expect(model.calls).toHaveLength(1);
    const blocks = segmentsOf(response).filter((s) => s.kind === 'blocks');
    expect(blocks.map((s) => s.blocks.map((b) => b.type))).toEqual([
      ['robProcedures_callnoreturn'],
      ['robProcedures_defnoreturn'],
    ]);
    expect(blocks.map((s) => s.declarations.map((d) => d.name))).toEqual([[], ['n']]);
    await conn.close();
  });

  it('keeps personal data from the model and message texts from the log', async () => {
    const model = new StubModel(['Ok!']);
    const { chat, log, conn } = await service(model);
    await chat.answer(request('Schreib mir an anna@example.org, wie ich fahre'), '192.0.2.1');
    const sent = model.calls[0]?.at(-1)?.content ?? '';
    expect(sent).not.toContain('anna@example.org');
    expect(sent).toContain('[…]');
    const logged = JSON.stringify(log);
    expect(logged).not.toContain('anna');
    expect(logged).not.toContain('fahre');
    expect(logged).not.toContain('192.0.2.1');
    await conn.close();
  });

  it('salts logged session hashes with a daily-rotating secret', async () => {
    let now = Date.UTC(2026, 10, 26, 12);
    const { chat, log, conn } = await service(new StubModel(['Ok!']), CONFIG, () => now);
    const sessionKey = 'stored-session-token-hash';
    await chat.answer(request(), '192.0.2.1', 'account', sessionKey);
    await chat.answer(request(), '192.0.2.1', 'account', sessionKey);
    now += 24 * 60 * 60 * 1000;
    await chat.answer(request(), '192.0.2.1', 'account', sessionKey);

    const sessions = log
      .filter(
        (e): e is Extract<ChatLogEntry, { event: 'chat_request' }> => e.event === 'chat_request',
      )
      .map((e) => e.session);
    const plainHash = crypto.createHash('sha256').update(sessionKey).digest('hex').slice(0, 12);
    expect(sessions).toHaveLength(3);
    expect(sessions[0]).toMatch(/^[0-9a-f]{12}$/);
    expect(sessions[0]).toBe(sessions[1]);
    expect(sessions[0]).not.toBe(plainHash);
    expect(sessions[2]).not.toBe(sessions[0]);
    await conn.close();
  });

  it('limits the requests of a session', async () => {
    const { chat, conn } = await service(new StubModel(['Ok!']));
    await chat.answer(request(), '192.0.2.1');
    await chat.answer(request(), '192.0.2.1');
    expect(await chat.answer(request(), '192.0.2.1')).toEqual({
      kind: 'rate_limited',
      retryAfterSeconds: 60,
    });
    await conn.close();
  });

  it('rests when the daily or monthly budget is used up, and alerts on the way', async () => {
    const tight = { ...CONFIG, budget: { dailyTokens: 1000, monthlyTokens: 2000 } };
    const { chat, log, conn } = await service(new StubModel(['Ok!']), tight);
    await chat.answer(request(), '192.0.2.1');
    expect(await chat.answer(request(), '192.0.2.1')).toEqual({
      kind: 'resting',
      until: 'tomorrow',
    });
    expect(log).toContainEqual({ event: 'chat_budget', share: 0.5, monthTokens: 1100 });
    await conn.close();
  });

  it('fires each monthly budget alert once under concurrent token updates', async () => {
    const conn = await createDatabaseClient('memory://');
    const log: ChatLogEntry[] = [];
    const budget = new ChatBudget(
      conn.db,
      { dailyTokens: 10_000, monthlyTokens: 2000 },
      (e) => log.push(e),
      () => Date.UTC(2026, 10, 26, 12),
    );
    const record = (robot: 'ev3dev' | 'mbot') =>
      budget.record({
        model: 'test-model',
        promptVersion: CHAT_PROMPT_VERSION,
        robot,
        inputTokens: 500,
        cachedInputTokens: 0,
        outputTokens: 100,
        hasBlocks: false,
        hasBlockRef: false,
        reasked: false,
        droppedSnippet: false,
      });
    await record('ev3dev');
    await Promise.all([record('ev3dev'), record('mbot')]);
    expect(log).toEqual([
      { event: 'chat_budget', share: 0.5, monthTokens: 1200 },
      { event: 'chat_budget', share: 0.8, monthTokens: 1800 },
    ]);
    await conn.close();
  });

  it("doesn't count a request whose model call failed", async () => {
    const failing: ChatModel = {
      name: 'test-model',
      price: PRICE,
      complete: () => Promise.reject(new ChatModelError('down')),
    };
    const { chat, conn } = await service(failing);
    expect(await chat.answer(request(), '192.0.2.1')).toEqual({
      kind: 'error',
      code: 'unavailable',
    });
    expect(await conn.db.select().from(chatUsage)).toEqual([]);
    await conn.close();
  });

  it('tracks per-platform usage, DSL errors, and one-time answer ratings with refs', async () => {
    const model = new StubModel([
      '```blocks\nfly_away()\n```',
      'See [[ui:share_program]] [[ui:tab_configuration]] [[cat:ACTION/DRIVE]] [[block:1]]\n```blocks\nmotorDiff_on(POWER: 30)\n```',
      '```blocks\nfly_away()\n```',
      '```blocks\n$missing = 1\n```',
    ]);
    const { chat, conn } = await service(model, {
      ...CONFIG,
      limits: {
        session: { perMinute: 10, perHour: 20 },
        ip: { perMinute: 20, perHour: 40 },
      },
    });
    const first = await chat.answer(request(), '192.0.2.1');
    const second = await chat.answer({ ...request(), sessionId: 'session-2' }, '192.0.2.2');
    if (first.kind !== 'answer' || second.kind !== 'answer') {
      throw new Error('Expected answer responses');
    }

    // Usage row includes both answers for ev3dev with structural flags.
    const usage = await conn.db.select().from(chatUsage);
    expect(usage).toEqual([
      expect.objectContaining({
        day: '2026-11-26',
        model: 'test-model',
        promptVersion: CHAT_PROMPT_VERSION,
        robot: 'ev3dev',
        requests: 2,
        answersWithBlocks: 1,
        answersWithBlockRef: 1,
        reasked: 2,
        droppedSnippets: 1,
      }),
    ]);

    // DSL errors recorded per phase and kind without storing text or variable names.
    const dslErrors = await conn.db.select().from(chatDslErrors);
    expect(dslErrors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          robot: 'ev3dev',
          phase: 'initial',
          errorKind: 'unknown_block',
          answers: 2,
          occurrences: 2,
        }),
        expect.objectContaining({
          robot: 'ev3dev',
          phase: 'reask',
          errorKind: 'undeclared_variable',
          answers: 1,
          occurrences: 1,
        }),
      ]),
    );

    // Rate first answer up (shown blocks + block ref + ui/category refs) and replay is ignored.
    await chat.rate({ answerId: first.answerId, rating: 'up' });
    await chat.rate({ answerId: first.answerId, rating: 'down' });
    // Rate second answer down (dropped snippet).
    await chat.rate({ answerId: second.answerId, rating: 'down' });
    // Unknown UUID is ignored.
    await chat.rate({ answerId: '00000000-0000-4000-8000-000000000000', rating: 'up' });

    expect(await conn.db.select().from(chatFeedback)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          day: '2026-11-26',
          model: 'test-model',
          robot: 'ev3dev',
          blocks: 'shown',
          hasBlockRef: true,
          up: 1,
          down: 0,
        }),
        expect.objectContaining({
          day: '2026-11-26',
          model: 'test-model',
          robot: 'ev3dev',
          blocks: 'dropped',
          hasBlockRef: false,
          up: 0,
          down: 1,
        }),
      ]),
    );
    expect(await conn.db.select().from(chatFeedbackRefs)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ robot: 'ev3dev', kind: 'ui', target: 'share_program', up: 1 }),
        expect.objectContaining({
          robot: 'ev3dev',
          kind: 'ui',
          target: 'tab_configuration',
          up: 1,
        }),
        expect.objectContaining({ robot: 'ev3dev', kind: 'category', target: 'ACTION', up: 1 }),
      ]),
    );
    await conn.close();
  });

  it('is disabled without a service, and init says so', async () => {
    const conn = await createDatabaseClient('memory://');
    const app = await buildFastifyApp({ db: conn.db });
    const chat = await app.inject({
      method: 'POST',
      url: '/api/chat',
      headers: { origin: 'http://localhost:80' },
      payload: request(),
    });
    expect(chat.json()).toEqual({ kind: 'error', code: 'disabled' });
    const init = await app.inject({ method: 'GET', url: '/api/init' });
    expect(init.json()).toMatchObject({ chat: { enabled: false } });
    await app.close();
    await conn.close();
  });
});

describe('chat providers', () => {
  it('prices the input and output tokens per million', () => {
    // 2000 input tokens at €0.10 and 200 output tokens at €0.30 per million.
    const usage = { inputTokens: 2000, cachedInputTokens: 0, outputTokens: 200 };
    expect(tokenCost(PRICE, usage)).toBeCloseTo(0.00026, 10);
    // 1500 of them from the cache at €0.02: 500 × 0.1 + 1500 × 0.02 + 200 × 0.3.
    const cached = { ...usage, cachedInputTokens: 1500 };
    expect(tokenCost({ ...PRICE, cachedInputCostPerMillion: 0.02 }, cached)).toBeCloseTo(
      0.00014,
      10,
    );
    // Without a cache price, cached tokens cost as much as the others.
    expect(tokenCost(PRICE, cached)).toBeCloseTo(0.00026, 10);
  });

  it('picks the default model config or the named one', () => {
    const test = CONFIG.providers.test;
    if (!test) throw new Error('no test provider');
    const costs = { inputCostPerMillion: 1, outputCostPerMillion: 2 };
    const first = { model: 'api-first', maxOutputTokens: 800, ...costs };
    const second = {
      model: 'api-second',
      maxOutputTokens: 4000,
      reasoningEffort: 'low' as const,
      timeoutMs: 5000,
      ...costs,
    };
    const other = { ...test, configs: { first, second } };
    const config: ChatConfig = { ...CONFIG, providers: { ...CONFIG.providers, other } };
    expect(modelConfig(config)).toMatchObject({ provider: 'test', name: 'test-model' });
    expect(modelConfig(config, 'other/second')).toMatchObject({
      provider: 'other',
      model: 'api-second',
      maxOutputTokens: 4000,
      reasoningEffort: 'low',
      timeoutMs: 5000,
    });
    expect(modelConfig(config, 'other/first').timeoutMs).toBe(1000);
    expect(() => modelConfig(config, 'other')).toThrow(/<provider>\/<config>/);
    expect(() => modelConfig(config, 'missing/first')).toThrow(/test, other/);
    expect(() => modelConfig(config, 'other/third')).toThrow(/first, second/);
    expect(commandLineArgument('chat-model', ['node', 'eval.ts', '--chat-model', 'a/b'])).toBe(
      'a/b',
    );
    expect(commandLineArgument('chat-model', ['node', 'eval.ts'])).toBeUndefined();
  });

  it('rejects a chat or judge model that names no model config of the providers', () => {
    expect(ChatConfigSchema.safeParse(CONFIG).success).toBe(true);
    for (const chatModel of ['missing/test-model', 'test/missing', 'test-model']) {
      expect(ChatConfigSchema.safeParse({ ...CONFIG, chatModel }).success).toBe(false);
    }
    for (const judgeModel of ['test/missing', 'test-model']) {
      expect(ChatConfigSchema.safeParse({ ...CONFIG, judgeModel }).success).toBe(false);
    }
    expect(ChatConfigSchema.safeParse({ ...CONFIG, judgeModel: 'test/test-model' }).success).toBe(
      true,
    );
  });
});

describe('chat rate limiter', () => {
  it('counts a whole network under one key that changes every day', () => {
    let now = Date.UTC(2026, 10, 26, 12);
    const limiter = new ChatRateLimiter(
      { session: { perMinute: 100, perHour: 100 }, ip: { perMinute: 1, perHour: 10 } },
      () => now,
    );
    expect(limiter.check('a', '2001:db8:1:2:3:4:5:6')).toBe(0);
    // Another device of the same /64 network shares its limit.
    expect(limiter.check('b', '2001:db8:1:2:9:9:9:9')).toBeGreaterThan(0);
    // Rotating across distinct /64 subnets within the same /48 hits the coarse subnet cap.
    expect(limiter.check('c', '2001:db8:1:3::1', false)).toBe(0);
    expect(limiter.check('d', '2001:db8:1:4::1', false)).toBeGreaterThan(0);
    now += 24 * 60 * 60 * 1000;
    expect(limiter.check('e', '2001:db8:1:2:9:9:9:9')).toBe(0);
  });

  it('keeps only the /64 prefix of an IPv6 address, however it is written', () => {
    expect(networkOf('2001:db8::1')).toBe('2001:db8:0:0');
    expect(networkOf('2001:0DB8:0:0:1::')).toBe('2001:db8:0:0');
    expect(networkOf('2001:db8:1:2::')).toBe('2001:db8:1:2');
    expect(networkOf('::1')).toBe('0:0:0:0');
    expect(networkOf('fe80::1%eth0')).toBe('fe80:0:0:0');
    expect(networkOf('::ffff:192.0.2.7')).toBe('192.0.2.7');
    expect(networkOf('192.0.2.7')).toBe('192.0.2.7');
  });
});

describe('trusted proxies', () => {
  it('parses TRUST_PROXY', () => {
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy('false')).toBe(false);
    expect(parseTrustProxy('true')).toBe(true);
    expect(parseTrustProxy('10.0.0.1, 10.1.0.0/16')).toEqual(['10.0.0.1', '10.1.0.0/16']);
  });

  it('takes the client IP from X-Forwarded-For only behind a trusted proxy', async () => {
    const conn = await createDatabaseClient('memory://');
    for (const [trustProxy, expected] of [
      [undefined, '127.0.0.1'],
      [true, '2001:db8::1'],
    ] as const) {
      const app = await buildFastifyApp({ db: conn.db, trustProxy });
      app.get('/ip', (request) => request.ip);
      const reply = await app.inject({
        method: 'GET',
        url: '/ip',
        headers: { 'x-forwarded-for': '2001:db8::1' },
      });
      expect(reply.body).toBe(expected);
      await app.close();
    }
    await conn.close();
  });
});

describe('OpenAI-compatible model', () => {
  afterEach(() => vi.unstubAllGlobals());

  const model = () => new OpenAiCompatibleModel(modelConfig(CONFIG), 'key');
  const replyWith = (body: string, status = 200) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(body, { status }))),
    );

  it('fails with a model error when the answer is not JSON', async () => {
    replyWith('<html>Bad gateway</html>');
    await expect(model().complete([{ role: 'user', content: 'Hi' }])).rejects.toThrow(
      ChatModelError,
    );
  });

  it("names the provider's reason when it answers with an error", async () => {
    replyWith(
      JSON.stringify({ error: { message: 'The model provider encountered an error.' } }),
      503,
    );
    await expect(model().complete([{ role: 'user', content: 'Hi' }])).rejects.toThrow(
      'The model answered 503: The model provider encountered an error.',
    );
  });

  it('reads the cache hits from the usage details or from the usage', async () => {
    const usage = { prompt_tokens: 100, completion_tokens: 3 };
    const answer = (extra: Record<string, unknown>) =>
      JSON.stringify({
        choices: [{ message: { content: 'Hi' } }],
        usage: { ...usage, ...extra },
      });
    replyWith(answer({ prompt_tokens_details: { cached_tokens: 80 }, cached_tokens: 70 }));
    expect(await model().complete([{ role: 'user', content: 'Hi' }])).toMatchObject({
      inputTokens: 100,
      cachedInputTokens: 80,
    });
    replyWith(answer({ prompt_tokens_details: null, cached_tokens: 70 }));
    expect(await model().complete([{ role: 'user', content: 'Hi' }])).toMatchObject({
      cachedInputTokens: 70,
    });
    replyWith(answer({}));
    expect(await model().complete([{ role: 'user', content: 'Hi' }])).not.toHaveProperty(
      'cachedInputTokens',
    );
  });

  it('estimates the tokens when the provider reports no usage', async () => {
    replyWith(JSON.stringify({ choices: [{ message: { content: 'Hello there!' } }] }));
    const completion = await model().complete([{ role: 'user', content: 'x'.repeat(400) }]);
    expect(completion).toEqual({ text: 'Hello there!', inputTokens: 100, outputTokens: 3 });
  });
});
