/** The chat buddy's deployment settings, from `config/chat.json`. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { z } from 'zod';

const WindowLimitSchema = z.object({
  perMinute: z.number().int().positive(),
  perHour: z.number().int().positive(),
});

/** A model with the settings to run it with. */
const ModelConfigSettingsSchema = z.object({
  /** The model's ID in the provider's API. */
  model: z.string().min(1),
  maxOutputTokens: z.number().int().positive().default(800),
  /** For a reasoning model; `none` keeps its thinking from using up the output tokens. */
  reasoningEffort: z.enum(['none', 'low', 'medium', 'high']).optional(),
  /** Replaces the provider's timeout, e.g. for a model that thinks before it answers. */
  timeoutMs: z.number().int().positive().optional(),
});

export const ModelProviderSchema = z.object({
  /** An OpenAI-compatible API, up to and including `/v1`. */
  baseUrl: z.url(),
  /** The environment variable that holds the API key, so the key stays out of the file. */
  apiKeyEnv: z.string().min(1),
  timeoutMs: z.number().int().positive().default(30000),
  temperature: z.number().min(0).max(2).default(0.3),
  /** The provider's model configurations to choose from, by a name of the deployment's choice. */
  configs: z
    .record(z.string().min(1), ModelConfigSettingsSchema)
    .refine((p) => Object.keys(p).length > 0, 'a provider needs a model configuration'),
});
export type ModelProvider = z.infer<typeof ModelProviderSchema>;

/** One model configuration of one provider, with the settings of both. */
export interface ModelConfig
  extends Omit<ModelProvider, 'configs'>,
    Omit<z.infer<typeof ModelConfigSettingsSchema>, 'timeoutMs'> {
  provider: string;
  /** The model configuration's name. */
  name: string;
}

export const ChatConfigSchema = z
  .object({
    enabled: z.boolean(),
    /** Whether anonymous users may chat, or only logged-in ones. */
    access: z.enum(['anonymous', 'login']),
    /** The provider and model configuration used unless `--provider` or `--model-config` picks others. */
    provider: z.string().min(1),
    config: z.string().min(1),
    /** The model APIs to choose from, by a name of the deployment's choice. */
    providers: z.record(z.string().min(1), ModelProviderSchema),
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
  .refine((c) => c.config in (c.providers[c.provider]?.configs ?? {}), {
    message: "config must name one of the provider's configs",
    path: ['config'],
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
 * The model configuration of that name, which may name its provider as `<provider>/<name>`.
 * Without a name, the default provider uses the default configuration, and another its first one.
 */
export function modelConfig(
  config: ChatConfig,
  provider: string = config.provider,
  name?: string,
): ModelConfig {
  const slash = name?.indexOf('/') ?? -1;
  if (name && slash > 0) [provider, name] = [name.slice(0, slash), name.slice(slash + 1)];
  const settings = config.providers[provider];
  if (!settings) {
    const known = Object.keys(config.providers).join(', ');
    throw new Error(`Unknown chat provider "${provider}"; the configuration has ${known}.`);
  }
  const { configs, ...rest } = settings;
  name ||= provider === config.provider ? config.config : Object.keys(configs)[0];
  const modelSettings = name === undefined ? undefined : configs[name];
  if (name === undefined || !modelSettings) {
    const known = Object.keys(configs).join(', ');
    throw new Error(`Unknown model config "${name}" of provider ${provider}; it has ${known}.`);
  }
  const timeoutMs = modelSettings.timeoutMs ?? rest.timeoutMs;
  return { ...rest, ...modelSettings, timeoutMs, provider, name };
}

/** The value of `--<flag> <value>` on the command line, if given. */
export function commandLineArgument(
  flag: string,
  argv: readonly string[] = process.argv,
): string | undefined {
  const index = argv.indexOf(`--${flag}`);
  return index >= 0 ? argv[index + 1] : undefined;
}
