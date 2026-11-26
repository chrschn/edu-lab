/** The chat buddy's deployment settings, from `config/chat.json`. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { z } from 'zod';

const WindowLimitSchema = z.object({
  perMinute: z.number().int().positive(),
  perHour: z.number().int().positive(),
});

export const ChatConfigSchema = z.object({
  enabled: z.boolean(),
  /** Whether anonymous users may chat, or only logged-in ones. */
  access: z.enum(['anonymous', 'login']),
  provider: z.object({
    /** An OpenAI-compatible API, up to and including `/v1`. */
    baseUrl: z.url(),
    model: z.string().min(1),
    /** The environment variable that holds the API key, so the key stays out of the file. */
    apiKeyEnv: z.string().min(1),
    timeoutMs: z.number().int().positive().default(30000),
    temperature: z.number().min(0).max(2).default(0.3),
    maxOutputTokens: z.number().int().positive().default(800),
  }),
  historyTokenBudget: z.number().int().positive().default(2000),
  limits: z.object({ session: WindowLimitSchema, ip: WindowLimitSchema }),
  /** Tokens in and out of all requests together. */
  budget: z.object({
    dailyTokens: z.number().int().positive(),
    monthlyTokens: z.number().int().positive(),
  }),
});
export type ChatConfig = z.infer<typeof ChatConfigSchema>;

const DEFAULT_CHAT_CONFIG_PATH = path.resolve(import.meta.dirname, '../../../../config/chat.json');

/** Reads the chat configuration; a missing file means the chat is disabled. */
export function loadChatConfig(
  configPath = process.env.EDU_LAB_CHAT_CONFIG || DEFAULT_CHAT_CONFIG_PATH,
): ChatConfig | undefined {
  if (!fs.existsSync(configPath)) return undefined;
  const parsed = ChatConfigSchema.safeParse(JSON.parse(fs.readFileSync(configPath, 'utf-8')));
  if (!parsed.success) {
    throw new Error(`Invalid chat configuration in ${configPath}: ${parsed.error.message}`);
  }
  return parsed.data;
}
