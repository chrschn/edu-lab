/** The AI chat buddy's API: what the web app sends and what the server answers. */
import { z } from 'zod';
import { LocaleCodeSchema } from './locale.js';
import {
  CategoryIdSchema,
  ConfigurationModelSchema,
  ExtensionIdSchema,
  TierSchema,
} from './manifest.js';
import { NeuralNetworkSchema } from './neural_network.js';

/** The chat buddy's name, shown in the drawer and given to the model. */
export const CHAT_BOT_NAME = 'Eddi';

/** The most characters of a user message. */
export const CHAT_MESSAGE_MAX_LENGTH = 500;
/** The most turns of earlier messages that the client sends along. */
export const CHAT_HISTORY_MAX_TURNS = 15;
/** The most characters of one earlier message; longer answers are sent cut off. */
export const CHAT_TURN_MAX_LENGTH = 4000;
/** Maximum nested input depth of a Blockly block tree in a chat request. */
export const CHAT_MAX_TREE_DEPTH = 128;
/** Maximum total Blockly blocks across a workspace sent to the chat buddy. */
export const CHAT_MAX_TOTAL_BLOCKS = 1000;
const CHAT_MAX_BLOCK_FIELDS = 320;
const CHAT_MAX_BLOCK_INPUTS = 320;

/** The lab's UI elements that an answer may point to with `[[ui:<id>]]`. */
export const ChatUiIdSchema = z.enum([
  'tab_program',
  'tab_configuration',
  'tab_nn',
  'drawer_sim',
  'drawer_code',
  'drawer_serial',
  'drawer_extensions',
  'section_lab',
  'section_tutorials',
  'section_gallery',
  'login',
  'login_group',
  'signup',
  'forgot_password',
  'account_menu',
  'account_view',
  'logout',
  'robot_selector',
  'program_menu',
  'save_program',
  'open_program',
  'save_version',
  'share_group',
  'save_status',
  'save_configuration',
  'language',
  'run_on_robot',
  'stop_robot',
  'share_program',
  'toolbox_search',
  'tier_beginner',
  'tier_expert',
  'sim_reset',
  'sim_robot',
  'sim_values',
  'sim_pen',
  'sim_scene',
  'sim_maximize',
  'sim_portrait',
]);
export type ChatUiId = z.infer<typeof ChatUiIdSchema>;

/** A serialized Blockly block, as `Blockly.serialization.blocks.save` writes it. */
export interface ChatBlockState {
  type: string;
  id: string;
  enabled?: boolean;
  disabledReasons?: string[];
  fields?: Record<string, unknown>;
  inputs?: Record<string, { block?: ChatBlockState; shadow?: ChatBlockState }>;
  next?: { block?: ChatBlockState };
  extraState?: unknown;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validates a `ChatBlockState` tree iteratively so flat `.next.block` chains and deep `inputs`
 * trees cannot overflow the V8 call stack before rate limiting.
 */
function validateChatBlockTree(
  root: unknown,
  counter: { blocks: number } = { blocks: 0 },
): string | undefined {
  const stack: Array<{ node: unknown; depth: number }> = [{ node: root, depth: 0 }];
  while (stack.length > 0) {
    const frame = stack.pop();
    if (!frame) break;
    if (frame.depth > CHAT_MAX_TREE_DEPTH) {
      return 'Block nesting exceeds maximum depth.';
    }
    let current: unknown = frame.node;
    while (current !== undefined) {
      counter.blocks++;
      if (counter.blocks > CHAT_MAX_TOTAL_BLOCKS) {
        return 'Program exceeds maximum block count.';
      }
      if (!isPlainRecord(current)) return 'Block must be an object.';
      if (
        typeof current.type !== 'string' ||
        current.type.length < 1 ||
        current.type.length > 100
      ) {
        return 'Invalid block type.';
      }
      if (typeof current.id !== 'string' || current.id.length > 100) {
        return 'Invalid block ID.';
      }
      if (current.enabled !== undefined && typeof current.enabled !== 'boolean') {
        return 'Invalid block enabled flag.';
      }
      if (current.disabledReasons !== undefined) {
        if (
          !Array.isArray(current.disabledReasons) ||
          current.disabledReasons.length > 16 ||
          !current.disabledReasons.every((r) => typeof r === 'string' && r.length <= 100)
        ) {
          return 'Invalid block disabledReasons.';
        }
      }
      if (current.fields !== undefined) {
        if (!isPlainRecord(current.fields)) return 'Invalid block fields.';
        const fieldKeys = Object.keys(current.fields);
        if (fieldKeys.length > CHAT_MAX_BLOCK_FIELDS || !fieldKeys.every((k) => k.length <= 100)) {
          return 'Too many or oversized block field keys.';
        }
      }
      if (current.inputs !== undefined) {
        if (!isPlainRecord(current.inputs)) return 'Invalid block inputs.';
        const inputEntries = Object.entries(current.inputs);
        if (inputEntries.length > CHAT_MAX_BLOCK_INPUTS) return 'Too many block inputs.';
        for (const [key, input] of inputEntries) {
          if (key.length > 100 || !isPlainRecord(input)) return 'Invalid block input entry.';
          if (input.block !== undefined) {
            stack.push({ node: input.block, depth: frame.depth + 1 });
          }
          if (input.shadow !== undefined) {
            stack.push({ node: input.shadow, depth: frame.depth + 1 });
          }
        }
      }
      if (current.next === undefined) {
        current = undefined;
      } else {
        if (!isPlainRecord(current.next)) return 'Invalid block next connection.';
        current = current.next.block;
      }
    }
  }
  return undefined;
}

export const ChatBlockStateSchema: z.ZodType<ChatBlockState> = z
  .unknown()
  .superRefine((value, ctx) => {
    const error = validateChatBlockTree(value);
    if (error) ctx.addIssue({ code: 'custom', message: error });
  }) as z.ZodType<ChatBlockState>;

export const ChatTurnSchema = z.object({
  role: z.enum(['user', 'assistant']),
  /** A user message, or the answer as the model wrote it. */
  text: z.string().max(CHAT_TURN_MAX_LENGTH),
});
export type ChatTurn = z.infer<typeof ChatTurnSchema>;

/** One message of the user, with what the lab currently shows. */
export const ChatRequestSchema = z.object({
  /** Random per browser tab; only used for rate limits. */
  sessionId: z.string().min(8).max(64),
  configuration: ConfigurationModelSchema,
  program: z.object({
    blocks: z.object({
      languageVersion: z.number(),
      blocks: z
        .array(z.unknown())
        .max(200)
        .superRefine((blocks, ctx) => {
          const counter = { blocks: 0 };
          for (let i = 0; i < blocks.length; i++) {
            const error = validateChatBlockTree(blocks[i], counter);
            if (error) {
              ctx.addIssue({ code: 'custom', path: [i], message: error });
              return;
            }
          }
        }) as unknown as z.ZodType<ChatBlockState[]>,
    }),
  }),
  activeExtensions: z.array(ExtensionIdSchema).max(16).default([]),
  /** The program's neural network, sent only while the xNN extension is active. */
  neuralNetwork: NeuralNetworkSchema.optional(),
  tier: TierSchema,
  locale: LocaleCodeSchema,
  message: z.string().trim().min(1).max(CHAT_MESSAGE_MAX_LENGTH),
  /** Earlier messages, oldest first; the server keeps none. */
  history: z
    .array(ChatTurnSchema)
    .max(CHAT_HISTORY_MAX_TURNS * 2)
    .default([]),
  /** Explicit 16+ evaluation consent required when the server runs in chat debug mode. */
  debugConsent: z.boolean().optional(),
});
export type ChatRequest = z.infer<typeof ChatRequestSchema>;

/** The currency a model provider bills in. */
export const ChatCurrencySchema = z.enum(['EUR', 'USD']);
export type ChatCurrency = z.infer<typeof ChatCurrencySchema>;

/**
 * What a server with chat debug mode enabled adds to an answer, to inspect the prompt and the
 * model's answer. Only for development and opt-in test instances, never used in production.
 */
export const ChatDebugSchema = z.object({
  /** The server's record of the exchange, which a rating with a comment is added to. */
  exchangeId: z.uuid(),
  model: z.string(),
  promptVersion: z.string(),
  /** The messages of the last model call; after a re-ask, they include the first answer. */
  messages: z.array(
    z.object({ role: z.enum(['system', 'user', 'assistant']), content: z.string() }),
  ),
  /** The tokens of all model calls of the answer. */
  inputTokens: z.number().int().nonnegative(),
  /** The input tokens read from the provider's cache, a part of `inputTokens`. */
  cachedInputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  /** The price of those tokens. */
  cost: z.number().nonnegative(),
  currency: ChatCurrencySchema,
  reasked: z.boolean(),
});
export type ChatDebug = z.infer<typeof ChatDebugSchema>;

/** A part of an answer, in the order shown. */
export const ChatSegmentSchema = z.discriminatedUnion('kind', [
  /** Plain text with simple markdown: bold, italic, inline code and lists. */
  z.object({ kind: z.literal('text'), text: z.string() }),
  /** Blocks to drag onto the workspace, as `Blockly.serialization.blocks.append` takes them. */
  z.object({
    kind: z.literal('blocks'),
    blocks: z.array(z.record(z.string(), z.unknown())),
    /** Variables to declare in the start block, unless the program has them. */
    declarations: z.array(
      z.object({
        name: z.string(),
        type: z.string(),
        value: z.record(z.string(), z.unknown()).optional(),
      }),
    ),
  }),
  z.object({ kind: z.literal('ui'), id: ChatUiIdSchema }),
  /** A toolbox category or subcategory, from a `[[cat:<category>/<subcategory>]]` reference. */
  z.object({
    kind: z.literal('category'),
    category: CategoryIdSchema,
    // Manifests define their subcategories, so the set is open.
    subcategory: z.string().optional(),
  }),
  /** A block of the program, by its `#<n>` reference in the request's program. */
  z.object({ kind: z.literal('block_ref'), ref: z.number().int().positive(), blockId: z.string() }),
]);
export type ChatSegment = z.infer<typeof ChatSegmentSchema>;

export const ChatResponseSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('answer'),
    /** One-time identifier for rating this answer server-side. */
    answerId: z.uuid(),
    segments: z.array(ChatSegmentSchema),
    /** The answer as the model wrote it, to send back as history. */
    raw: z.string(),
    /** A block snippet was dropped because it couldn't be read. */
    droppedSnippet: z.boolean(),
    /** Only when the server runs in chat debug mode. */
    debug: ChatDebugSchema.optional(),
  }),
  z.object({ kind: z.literal('rate_limited'), retryAfterSeconds: z.number().int().nonnegative() }),
  /** The daily or monthly budget is used up. */
  z.object({ kind: z.literal('resting'), until: z.enum(['tomorrow', 'next_month']) }),
  z.object({
    kind: z.literal('error'),
    code: z.enum(['disabled', 'login_required', 'unavailable']),
  }),
]);
export type ChatResponse = z.infer<typeof ChatResponseSchema>;

export const ChatFeedbackSchema = z.object({
  answerId: z.uuid(),
  rating: z.enum(['up', 'down']),
});
export type ChatFeedback = z.infer<typeof ChatFeedbackSchema>;

/** A rating of an exchange, with the reason and the chat up to it (chat debug mode only). */
export const ChatDebugFeedbackSchema = z.object({
  exchangeId: z.uuid(),
  rating: z.enum(['up', 'down']),
  comment: z.string().max(4000).optional(),
  /** The chat up to the answer, as the debug tools copy it. */
  transcript: z.string().max(200_000),
  rttMs: z.number().int().nonnegative().optional(),
});
export type ChatDebugFeedback = z.infer<typeof ChatDebugFeedbackSchema>;

/** Matches obvious personal data: email addresses, phone numbers and street addresses. */
export const PERSONAL_DATA_PATTERNS: readonly RegExp[] = [
  /[\w.+-]+@[\w-]+\.[\w.-]+/,
  /(?:\+|\b0)\d[\d /-]{6,}\d/,
  /\b[a-zäöüß]+[\s-]?(?:straße|strasse|str\.|weg|gasse|platz|allee|street|road|avenue|lane)\s*\d+/i,
];

/** Whether the text contains obvious personal data. */
export function containsPersonalData(text: string): boolean {
  return PERSONAL_DATA_PATTERNS.some((pattern) => pattern.test(text));
}

/** The text with obvious personal data replaced by `[…]`. */
export function redactPersonalData(text: string): string {
  return PERSONAL_DATA_PATTERNS.reduce(
    (redacted, pattern) => redacted.replace(new RegExp(pattern.source, `${pattern.flags}g`), '[…]'),
    text,
  );
}
