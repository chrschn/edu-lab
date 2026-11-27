/** Answers chat requests: limits, prompt, model, block snippets and the budget. */
import * as crypto from 'node:crypto';
import type { ChatDebugFeedback, ChatFeedback, ChatRequest, ChatResponse } from '@edulab/protocol';
import { redactPersonalData } from '@edulab/protocol';
import { sql } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import { chatFeedback } from '../db/schema.js';
import { parseAnswer, reaskMessage } from './answer_parser.js';
import { ChatBudget } from './budget.js';
import type { ChatConfig } from './chat_config.js';
import type { ChatDebugExchange } from './chat_debug_store.js';
import { ChatDebugStore } from './chat_debug_store.js';
import type { ChatLog, ChatRequestLogEntry } from './chat_log.js';
import { consoleChatLog } from './chat_log.js';
import type { ChatModel } from './llm_client.js';
import { ChatModelError } from './llm_client.js';
import { buildChatPrompt } from './prompt_builder.js';
import { CHAT_PROMPT_VERSION } from './prompt_version.js';
import { ChatRateLimiter } from './rate_limiter.js';
import { loadChatLocale } from './chat_locale.js';

export interface ChatServiceOptions {
  config: ChatConfig;
  model: ChatModel;
  db: AppDatabase;
  log?: ChatLog;
  clock?: () => number;
  debug?: boolean;
}

const sessionHash = (sessionId: string) =>
  crypto.createHash('sha256').update(sessionId).digest('hex').slice(0, 12);

export class ChatService {
  private readonly limiter: ChatRateLimiter;
  private readonly budget: ChatBudget;
  private readonly log: ChatLog;
  private readonly clock: () => number;
  private readonly debugStore: ChatDebugStore | undefined;

  constructor(private readonly options: ChatServiceOptions) {
    this.clock = options.clock ?? Date.now;
    this.log = options.log ?? consoleChatLog;
    this.limiter = new ChatRateLimiter(options.config.limits, this.clock);
    this.budget = new ChatBudget(options.db, options.config.budget, this.log, this.clock);
    this.debugStore = options.debug ? new ChatDebugStore(options.db) : undefined;
  }

  /** Whether the server is a dev server with the chat's debug tools. */
  get debug(): boolean {
    return this.debugStore !== undefined;
  }

  get access(): ChatConfig['access'] {
    return this.options.config.access;
  }

  async answer(request: ChatRequest, ip: string): Promise<ChatResponse> {
    const started = this.clock();
    const entry: Omit<ChatRequestLogEntry, 'outcome'> = {
      event: 'chat_request',
      model: this.options.model.name,
      promptVersion: CHAT_PROMPT_VERSION,
      session: sessionHash(request.sessionId),
      inputTokens: 0,
      outputTokens: 0,
      latencyMs: 0,
      reasked: false,
      droppedSnippet: false,
    };
    const done = (outcome: ChatRequestLogEntry['outcome'], response: ChatResponse) => {
      this.log({ ...entry, outcome, latencyMs: this.clock() - started });
      return response;
    };

    // The API has no login sessions yet, so a deployment that requires login can't chat.
    if (this.options.config.access === 'login') {
      return done('login_required', { kind: 'error', code: 'login_required' });
    }
    const wait = this.limiter.check(request.sessionId, ip);
    if (wait > 0) return done('rate_limited', { kind: 'rate_limited', retryAfterSeconds: wait });
    const resting = await this.budget.exhausted();
    if (resting) return done('resting', { kind: 'resting', until: resting });

    // Block labels and default texts are translated with the lab's and Blockly's messages.
    await loadChatLocale(request.locale);
    // Personal data that slips past the client's warning never reaches the model.
    const prompt = buildChatPrompt(
      {
        ...request,
        message: redactPersonalData(request.message),
        history: request.history.map((t) => ({ ...t, text: redactPersonalData(t.text) })),
      },
      { historyTokenBudget: this.options.config.historyTokenBudget },
    );
    const answerContext = {
      context: prompt.context,
      refs: prompt.refs,
      symbols: prompt.symbols,
      locale: request.locale,
    };
    let messages = prompt.messages;
    try {
      let completion = await this.options.model.complete(messages);
      entry.inputTokens += completion.inputTokens;
      entry.outputTokens += completion.outputTokens;
      let parsed = parseAnswer(completion.text, answerContext);
      if (parsed.invalid.length > 0) {
        // One more try with the parser's errors; snippets still unreadable then are dropped.
        entry.reasked = true;
        messages = [
          ...prompt.messages,
          { role: 'assistant', content: completion.text },
          { role: 'user', content: reaskMessage(parsed.invalid) },
        ];
        completion = await this.options.model.complete(messages);
        entry.inputTokens += completion.inputTokens;
        entry.outputTokens += completion.outputTokens;
        parsed = parseAnswer(completion.text, answerContext);
        entry.droppedSnippet = parsed.invalid.length > 0;
      }
      await this.budget.record(entry.inputTokens, entry.outputTokens);
      // Dev only: keep the exchange and append the prompt and the tokens.
      const { event: _event, ...metadata } = entry;
      const exchangeId = await this.debugStore?.record({
        ...metadata,
        latencyMs: this.clock() - started,
        request,
        prompt: messages,
        answer: completion.text,
      });
      return done('answer', {
        kind: 'answer',
        segments: parsed.segments,
        raw: completion.text,
        droppedSnippet: entry.droppedSnippet,
        ...(exchangeId && {
          debug: {
            exchangeId,
            model: entry.model,
            promptVersion: entry.promptVersion,
            messages,
            inputTokens: entry.inputTokens,
            outputTokens: entry.outputTokens,
            reasked: entry.reasked,
          },
        }),
      });
    } catch (error) {
      if (!(error instanceof ChatModelError)) throw error;
      this.log({ event: 'chat_error', message: error.message });
      // Only a re-ask that failed after a first answer used tokens.
      if (entry.inputTokens + entry.outputTokens > 0) {
        await this.budget.record(entry.inputTokens, entry.outputTokens);
      }
      return done('unavailable', { kind: 'error', code: 'unavailable' });
    }
  }

  /** Counts a rating for today's model and prompt version; nothing else is stored. */
  async rate(feedback: ChatFeedback): Promise<void> {
    const up = feedback.rating === 'up' ? 1 : 0;
    await this.options.db
      .insert(chatFeedback)
      .values({
        day: new Date(this.clock()).toISOString().slice(0, 10),
        model: this.options.model.name,
        promptVersion: CHAT_PROMPT_VERSION,
        up,
        down: 1 - up,
      })
      .onConflictDoUpdate({
        target: [chatFeedback.day, chatFeedback.model, chatFeedback.promptVersion],
        set: {
          up: sql`${chatFeedback.up} + ${up}`,
          down: sql`${chatFeedback.down} + ${1 - up}`,
        },
      });
  }

  /** Adds a rating with its reason to a kept, unrated exchange (dev only); false if it can't. */
  async rateExchange(feedback: ChatDebugFeedback): Promise<boolean> {
    return (await this.debugStore?.rate(feedback, new Date(this.clock()))) ?? false;
  }

  /** The rated exchanges, newest first (dev only). */
  async ratedExchanges(): Promise<ChatDebugExchange[]> {
    return (await this.debugStore?.rated()) ?? [];
  }
}
