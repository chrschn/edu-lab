/** The chat buddy's deployment settings, from `config/chat.json`. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { z } from 'zod';

const WindowLimitSchema = z.object({
  perMinute: z.number().int().positive(),
  perHour: z.number().int().positive(),
});

const ChatModelSettingsSchema = z.object({
  /** For a reasoning model; `none` keeps its thinking from using up the output tokens. */
  reasoningEffort: z.enum(['none', 'low', 'medium', 'high']).optional(),
});

export const ChatProviderSchema = z.object({
  /** An OpenAI-compatible API, up to and including `/v1`. */
  baseUrl: z.url(),
  /** The environment variable that holds the API key, so the key stays out of the file. */
  apiKeyEnv: z.string().min(1),
  timeoutMs: z.number().int().positive().default(30000),
  temperature: z.number().min(0).max(2).default(0.3),
  maxOutputTokens: z.number().int().positive().default(800),
  /** The provider's models to choose from, by their ID in the API. */
  models: z
    .record(z.string().min(1), ChatModelSettingsSchema)
    .refine((m) => Object.keys(m).length > 0, 'a provider needs a model'),
});
export type ChatProvider = z.infer<typeof ChatProviderSchema>;

/** One model of one provider, with the settings of both. */
export interface ChatEndpoint extends Omit<ChatProvider, 'models'> {
  provider: string;
  model: string;
  reasoningEffort?: 'none' | 'low' | 'medium' | 'high';
}

export const ChatConfigSchema = z
  .object({
    enabled: z.boolean(),
    /** Whether anonymous users may chat, or only logged-in ones. */
    access: z.enum(['anonymous', 'login']),
    /** The provider and model used unless `--provider` or `--model` picks others. */
    provider: z.string().min(1),
    model: z.string().min(1),
    /** The model APIs to choose from, by a name of the deployment's choice. */
    providers: z.record(z.string().min(1), ChatProviderSchema),
    historyTokenBudget: z.number().int().positive().default(2000),
    limits: z.object({ session: WindowLimitSchema, ip: WindowLimitSchema }),
    /** Tokens in and out of all requests together. */
    budget: z.object({
      dailyTokens: z.number().int().positive(),
      monthlyTokens: z.number().int().positive(),
    }),
  })
  .refine((c) => c.provider in c.providers, {
    message: 'provider must name one of the providers',
    path: ['provider'],
  })
  .refine((c) => c.model in (c.providers[c.provider]?.models ?? {}), {
    message: "model must name one of the provider's models",
    path: ['model'],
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

/**
 * The model to use: `model` may name its provider as `<provider>/<model>`. Without a model, the
 * configuration's default provider uses its default model, and another provider its first one.
 */
export function chatEndpoint(
  config: ChatConfig,
  provider: string = config.provider,
  model?: string,
): ChatEndpoint {
  const slash = model?.indexOf('/') ?? -1;
  if (model && slash > 0) [provider, model] = [model.slice(0, slash), model.slice(slash + 1)];
  const settings = config.providers[provider];
  if (!settings) {
    const known = Object.keys(config.providers).join(', ');
    throw new Error(`Unknown chat provider "${provider}"; the configuration has ${known}.`);
  }
  const { models, ...rest } = settings;
  model ||= provider === config.provider ? config.model : Object.keys(models)[0];
  const modelSettings = model === undefined ? undefined : models[model];
  if (model === undefined || !modelSettings) {
    const known = Object.keys(models).join(', ');
    throw new Error(`Unknown model "${model}" of provider ${provider}; it has ${known}.`);
  }
  return { ...rest, ...modelSettings, provider, model };
}

/** The value of `--<flag> <value>` on the command line, if given. */
export function commandLineArgument(
  flag: string,
  argv: readonly string[] = process.argv,
): string | undefined {
  const index = argv.indexOf(`--${flag}`);
  return index >= 0 ? argv[index + 1] : undefined;
}
