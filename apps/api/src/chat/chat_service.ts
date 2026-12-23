/** Answers chat requests: limits, prompt, model, block snippets and the budget. */
import * as crypto from 'node:crypto';
import type {
  ChatBlocksState,
  ChatDebugFeedback,
  ChatFeedback,
  ChatRequest,
  ChatResponse,
  ChatSegment,
  ChatUiId,
  DslErrorKind,
  DslErrorPhase,
  RobotId,
  SessionKind,
} from '@edulab/protocol';
import { getPlatformManifest } from '@edulab/platforms';
import { StandardCategorySchema, redactPersonalData } from '@edulab/protocol';
import { sql } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import { chatDslErrors, chatFeedback, chatFeedbackRefs } from '../db/schema.js';
import type { InvalidSnippet } from './answer_parser.js';
import { parseAnswer, reaskMessage } from './answer_parser.js';
import { ChatBudget } from './budget.js';
import type { ChatConfig, TokenUsage } from './chat_config.js';
import { tokenCost } from './chat_config.js';
import { ChatDebugStore } from './chat_debug_store.js';
import type { ChatLog, ChatRequestLogEntry } from './chat_log.js';
import { consoleChatLog } from './chat_log.js';
import type { ChatModel } from './llm_client.js';
import { ChatModelError } from './llm_client.js';
import { PendingFeedbackStore } from './pending_feedback.js';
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

const DAY_MS = 24 * 60 * 60 * 1000;

export class ChatService {
  private readonly limiter: ChatRateLimiter;
  private readonly budget: ChatBudget;
  private readonly pendingFeedback = new PendingFeedbackStore();
  private readonly log: ChatLog;
  private readonly clock: () => number;
  private readonly debugStore: ChatDebugStore | undefined;
  private sessionLogSecret = crypto.randomBytes(32);
  private sessionLogDay: number;

  constructor(private readonly options: ChatServiceOptions) {
    this.clock = options.clock ?? Date.now;
    this.sessionLogDay = Math.floor(this.clock() / DAY_MS);
    this.log = options.log ?? consoleChatLog;
    this.limiter = new ChatRateLimiter(options.config.limits, this.clock);
    this.budget = new ChatBudget(options.db, options.config.budget, this.log, this.clock);
    this.debugStore = options.debug ? new ChatDebugStore(options.db) : undefined;
  }

  /** Salted 12-char session key for logs; rotates daily so it cannot match `sessions.tokenHash`. */
  private sessionHash(sessionId: string, now: number): string {
    const day = Math.floor(now / DAY_MS);
    if (day !== this.sessionLogDay) {
      this.sessionLogSecret = crypto.randomBytes(32);
      this.sessionLogDay = day;
    }
    return crypto
      .createHmac('sha256', this.sessionLogSecret)
      .update(sessionId)
      .digest('hex')
      .slice(0, 12);
  }

  /** Whether the server runs with the chat's debug tools and exchange logging. */
  get debug(): boolean {
    return this.debugStore !== undefined;
  }

  get access(): ChatConfig['access'] {
    return this.options.config.access;
  }

  get productionUrl(): string {
    return this.options.config.productionUrl;
  }

  /** @param user How the user is logged in, or null if not. */
  async answer(
    request: ChatRequest,
    ip: string,
    user: SessionKind | null = null,
    serverSessionKey?: string,
  ): Promise<ChatResponse> {
    const started = this.clock();
    const entry: Omit<ChatRequestLogEntry, 'outcome'> = {
      event: 'chat_request',
      model: this.options.model.name,
      promptVersion: CHAT_PROMPT_VERSION,
      session: this.sessionHash(serverSessionKey ?? request.sessionId, started),
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
      cost: 0,
      currency: this.options.model.price.currency,
      latencyMs: 0,
      reasked: false,
      droppedSnippet: false,
    };
    const done = (outcome: ChatRequestLogEntry['outcome'], response: ChatResponse) => {
      this.log({ ...entry, outcome, cost: this.cost(entry), latencyMs: this.clock() - started });
      return response;
    };

    if (this.options.config.access === 'login' && !user) {
      return done('login_required', { kind: 'error', code: 'login_required' });
    }
    const wait = this.limiter.check(
      serverSessionKey ?? request.sessionId,
      ip,
      serverSessionKey !== undefined,
    );
    if (wait > 0) return done('rate_limited', { kind: 'rate_limited', retryAfterSeconds: wait });
    const resting = await this.budget.exhausted();
    if (resting) return done('resting', { kind: 'resting', until: resting });

    // Block labels and default texts are translated with the lab's and Blockly's messages.
    await loadChatLocale(request.locale);
    // Personal data that slips past the client's warning never reaches the model or debug store.
    const redactedRequest: ChatRequest = {
      ...request,
      message: redactPersonalData(request.message),
      history: request.history.map((t) => ({ ...t, text: redactPersonalData(t.text) })),
    };
    const prompt = buildChatPrompt(redactedRequest, {
      historyTokenBudget: this.options.config.historyTokenBudget,
      user,
    });
    const answerContext = {
      context: prompt.context,
      refs: prompt.refs,
      categories: prompt.categories,
      symbols: prompt.symbols,
      locale: request.locale,
    };
    let messages = prompt.messages;
    const robot = request.configuration.robot;
    const manifest = getPlatformManifest(robot);
    try {
      let completion = await this.options.model.complete(messages);
      entry.inputTokens += completion.inputTokens;
      entry.cachedInputTokens += completion.cachedInputTokens ?? 0;
      entry.outputTokens += completion.outputTokens;
      let parsed = parseAnswer(completion.text, answerContext);
      if (parsed.invalid.length > 0) {
        await this.recordDslErrors(robot, 'initial', parsed.invalid);
        // One more try with the parser's errors; snippets still unreadable then are dropped.
        entry.reasked = true;
        messages = [
          ...prompt.messages,
          { role: 'assistant', content: completion.text },
          { role: 'user', content: reaskMessage(parsed.invalid) },
        ];
        completion = await this.options.model.complete(messages);
        entry.inputTokens += completion.inputTokens;
        entry.cachedInputTokens += completion.cachedInputTokens ?? 0;
        entry.outputTokens += completion.outputTokens;
        parsed = parseAnswer(completion.text, answerContext);
        if (parsed.invalid.length > 0) {
          await this.recordDslErrors(robot, 'reask', parsed.invalid);
          entry.droppedSnippet = true;
        }
      }
      const hasBlocks = parsed.segments.some((s) => s.kind === 'blocks');
      const hasBlockRef = parsed.segments.some((s) => s.kind === 'block_ref');
      const blocks: ChatBlocksState = entry.droppedSnippet
        ? 'dropped'
        : hasBlocks
          ? 'shown'
          : 'none';
      const uiRefs = extractUiRefs(parsed.segments);
      const customCategories = new Set(manifest?.customCategories.map((c) => c.id) ?? []);
      const categoryRefs = extractCategoryRefs(parsed.segments, customCategories);

      await this.budget.record({
        model: entry.model,
        promptVersion: entry.promptVersion,
        robot,
        inputTokens: entry.inputTokens,
        cachedInputTokens: entry.cachedInputTokens,
        outputTokens: entry.outputTokens,
        hasBlocks,
        hasBlockRef,
        reasked: entry.reasked,
        droppedSnippet: entry.droppedSnippet,
      });
      const answerId = this.pendingFeedback.remember(
        {
          model: entry.model,
          promptVersion: entry.promptVersion,
          robot,
          blocks,
          hasBlockRef,
          uiRefs,
          categoryRefs,
        },
        this.clock(),
      );
      // Debug mode only: keep the redacted exchange and append the prompt and the tokens.
      const { event: _event, ...metadata } = entry;
      const exchangeId = await this.debugStore?.record({
        ...metadata,
        cost: this.cost(entry),
        createdAt: new Date(this.clock()),
        locale: request.locale,
        latencyMs: this.clock() - started,
        request: redactedRequest,
        prompt: messages,
        answer: completion.text,
      });
      return done('answer', {
        kind: 'answer',
        answerId,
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
            cachedInputTokens: entry.cachedInputTokens,
            outputTokens: entry.outputTokens,
            cost: this.cost(entry),
            currency: entry.currency,
            reasked: entry.reasked,
          },
        }),
      });
    } catch (error) {
      if (!(error instanceof ChatModelError)) throw error;
      this.log({ event: 'chat_error', message: error.message });
      // Only a re-ask that failed after a first answer used tokens.
      if (entry.inputTokens + entry.outputTokens > 0) {
        await this.budget.record({
          model: entry.model,
          promptVersion: entry.promptVersion,
          robot,
          inputTokens: entry.inputTokens,
          cachedInputTokens: entry.cachedInputTokens,
          outputTokens: entry.outputTokens,
          hasBlocks: false,
          hasBlockRef: false,
          reasked: entry.reasked,
          droppedSnippet: entry.droppedSnippet,
        });
      }
      return done('unavailable', { kind: 'error', code: 'unavailable' });
    }
  }

  /** Counts DSL parser errors per kind and phase for the given platform. */
  private async recordDslErrors(
    robot: RobotId,
    phase: DslErrorPhase,
    invalid: readonly InvalidSnippet[],
  ): Promise<void> {
    const counts = new Map<DslErrorKind, number>();
    for (const snippet of invalid) {
      for (const error of snippet.errors) {
        counts.set(error.kind, (counts.get(error.kind) ?? 0) + 1);
      }
    }
    const day = new Date(this.clock()).toISOString().slice(0, 10);
    for (const [errorKind, occurrences] of counts) {
      await this.options.db
        .insert(chatDslErrors)
        .values({
          day,
          model: this.options.model.name,
          promptVersion: CHAT_PROMPT_VERSION,
          robot,
          phase,
          errorKind,
          answers: 1,
          occurrences,
        })
        .onConflictDoUpdate({
          target: [
            chatDslErrors.day,
            chatDslErrors.model,
            chatDslErrors.promptVersion,
            chatDslErrors.robot,
            chatDslErrors.phase,
            chatDslErrors.errorKind,
          ],
          set: {
            answers: sql`${chatDslErrors.answers} + 1`,
            occurrences: sql`${chatDslErrors.occurrences} + ${occurrences}`,
          },
        });
    }
  }

  /** The price of a request's tokens with the model's current price. */
  private cost(usage: TokenUsage): number {
    return tokenCost(this.options.model.price, usage);
  }

  /** Counts a rating against its server-held metadata; unknown, expired, or duplicate IDs drop. */
  async rate(feedback: ChatFeedback): Promise<void> {
    const meta = this.pendingFeedback.consume(feedback.answerId, this.clock());
    if (!meta) return;
    const day = new Date(this.clock()).toISOString().slice(0, 10);
    const up = feedback.rating === 'up' ? 1 : 0;
    const down = 1 - up;
    await this.options.db
      .insert(chatFeedback)
      .values({
        day,
        model: meta.model,
        promptVersion: meta.promptVersion,
        robot: meta.robot,
        blocks: meta.blocks,
        hasBlockRef: meta.hasBlockRef,
        up,
        down,
      })
      .onConflictDoUpdate({
        target: [
          chatFeedback.day,
          chatFeedback.model,
          chatFeedback.promptVersion,
          chatFeedback.robot,
          chatFeedback.blocks,
          chatFeedback.hasBlockRef,
        ],
        set: {
          up: sql`${chatFeedback.up} + ${up}`,
          down: sql`${chatFeedback.down} + ${down}`,
        },
      });
    const refs: Array<{ kind: 'ui' | 'category'; target: string }> = [
      ...meta.uiRefs.map((target) => ({ kind: 'ui' as const, target })),
      ...meta.categoryRefs.map((target) => ({ kind: 'category' as const, target })),
    ];
    for (const ref of refs) {
      await this.options.db
        .insert(chatFeedbackRefs)
        .values({
          day,
          model: meta.model,
          promptVersion: meta.promptVersion,
          robot: meta.robot,
          kind: ref.kind,
          target: ref.target,
          up,
          down,
        })
        .onConflictDoUpdate({
          target: [
            chatFeedbackRefs.day,
            chatFeedbackRefs.model,
            chatFeedbackRefs.promptVersion,
            chatFeedbackRefs.robot,
            chatFeedbackRefs.kind,
            chatFeedbackRefs.target,
          ],
          set: {
            up: sql`${chatFeedbackRefs.up} + ${up}`,
            down: sql`${chatFeedbackRefs.down} + ${down}`,
          },
        });
    }
  }

  /** Adds a rating with its reason to a kept, unrated exchange (dev only); false if it can't. */
  async rateExchange(feedback: ChatDebugFeedback): Promise<boolean> {
    return (await this.debugStore?.rate(feedback, new Date(this.clock()))) ?? false;
  }
}

function extractUiRefs(segments: readonly ChatSegment[]): ChatUiId[] {
  const seen = new Set<ChatUiId>();
  for (const segment of segments) {
    if (segment.kind === 'ui') seen.add(segment.id);
  }
  return [...seen];
}

function extractCategoryRefs(
  segments: readonly ChatSegment[],
  customCategories: ReadonlySet<string>,
): string[] {
  const seen = new Set<string>();
  for (const segment of segments) {
    if (segment.kind !== 'category') continue;
    const category =
      StandardCategorySchema.safeParse(segment.category).success ||
      customCategories.has(segment.category)
        ? segment.category
        : 'PXT';
    seen.add(category);
  }
  return [...seen];
}
