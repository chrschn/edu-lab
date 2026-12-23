/** The chat buddy's deployment settings, from `config/chat.json`. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ChatCurrency } from '@edulab/protocol';
import { ChatCurrencySchema } from '@edulab/protocol';
import { z } from 'zod';

/** The `judgeModel` that turns the eval's judge off. */
export const NO_JUDGE = 'none';

/** Default production EDU Lab URL linked from test-instance notices. */
export const DEFAULT_PRODUCTION_URL = 'https://lab.example.org';

/** A model configuration of a provider, as `<provider>/<config>`. */
const ModelRefSchema = z.string().regex(/^[^/]+\/[^/]+$/, 'name a model as "<provider>/<config>"');

/** The provider and the model configuration's name in a `<provider>/<config>` reference. */
export function splitModelRef(ref: string): { provider: string; name: string } {
  const slash = ref.indexOf('/');
  return { provider: ref.slice(0, slash), name: ref.slice(slash + 1) };
}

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
  /** Replaces the provider's temperature, e.g. 0 for the eval's judge. */
  temperature: z.number().min(0).max(2).optional(),
  /** The price of a million input tokens, in the provider's currency. */
  inputCostPerMillion: z.number().nonnegative(),
  /** The price of a million output tokens, in the provider's currency. */
  outputCostPerMillion: z.number().nonnegative(),
  /** The price of a million input tokens read from the provider's cache, if lower. */
  cachedInputCostPerMillion: z.number().nonnegative().optional(),
});

export const ModelProviderSchema = z.object({
  /** An OpenAI-compatible API, up to and including `/v1`. */
  baseUrl: z.url(),
  /** The environment variable that holds the API key, so the key stays out of the file. */
  apiKeyEnv: z.string().min(1),
  timeoutMs: z.number().int().positive().default(30000),
  temperature: z.number().min(0).max(2).default(0.3),
  /** The currency of the model configurations' prices. */
  currency: ChatCurrencySchema,
  /** The provider's model configurations to choose from, by a name of the deployment's choice. */
  configs: z
    .record(z.string().min(1), ModelConfigSettingsSchema)
    .refine((p) => Object.keys(p).length > 0, 'a provider needs a model configuration'),
});
export type ModelProvider = z.infer<typeof ModelProviderSchema>;

/** The price of a model's tokens. */
export interface ModelPrice {
  currency: ChatCurrency;
  inputCostPerMillion: number;
  outputCostPerMillion: number;
  cachedInputCostPerMillion?: number;
}

/** The tokens of a request. */
export interface TokenUsage {
  inputTokens: number;
  /** The input tokens read from the provider's cache, a part of `inputTokens`. */
  cachedInputTokens: number;
  outputTokens: number;
}

/** The price of the tokens of a request. */
export function tokenCost(price: ModelPrice, usage: TokenUsage): number {
  // Without a cache price, cached tokens cost as much as the others.
  const cachedPrice = price.cachedInputCostPerMillion ?? price.inputCostPerMillion;
  const cached = Math.min(usage.cachedInputTokens, usage.inputTokens);
  return (
    ((usage.inputTokens - cached) * price.inputCostPerMillion +
      cached * cachedPrice +
      usage.outputTokens * price.outputCostPerMillion) /
    1e6
  );
}

/** One model configuration of one provider, with the settings of both. */
export interface ModelConfig
  extends Omit<ModelProvider, 'configs'>,
    Omit<z.infer<typeof ModelConfigSettingsSchema>, 'timeoutMs' | 'temperature'> {
  provider: string;
  /** The model configuration's name. */
  name: string;
}

export const ChatConfigSchema = z
  .object({
    enabled: z.boolean(),
    /** Whether anonymous users may chat, or only logged-in ones. */
    access: z.enum(['anonymous', 'login']),
    /** Records prompts, answers and ratings in `chat_debug_feedback` (test deployments only). */
    debug: z.boolean().default(false),
    /** Regular production Lab URL linked from test-instance notices (`http:`/`https:` only). */
    productionUrl: z
      .url()
      .refine((u) => u.startsWith('https://') || u.startsWith('http://'), {
        message: 'productionUrl must use http or https',
      })
      .default(DEFAULT_PRODUCTION_URL),
    /** The model the chat answers with, unless `--chat-model` picks another. */
    chatModel: ModelRefSchema,
    /** The model `chat:eval` judges answers with, unless `--judge-model` picks another; `none` for none. */
    judgeModel: z.union([ModelRefSchema, z.literal(NO_JUDGE)]).default(NO_JUDGE),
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
  .refine((c) => hasModel(c.providers, c.chatModel), {
    message: 'chatModel must name a model config of the providers',
    path: ['chatModel'],
  })
  .refine((c) => c.judgeModel === NO_JUDGE || hasModel(c.providers, c.judgeModel), {
    message: 'judgeModel must name a model config of the providers, or be "none"',
    path: ['judgeModel'],
  });
export type ChatConfig = z.infer<typeof ChatConfigSchema>;

/** Whether the providers have the model configuration `<provider>/<config>`. */
function hasModel(providers: Record<string, ModelProvider>, ref: string): boolean {
  const { provider, name } = splitModelRef(ref);
  return name in (providers[provider]?.configs ?? {});
}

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

/** The model configuration that `<provider>/<config>` names, the chat model by default. */
export function modelConfig(config: ChatConfig, ref: string = config.chatModel): ModelConfig {
  const { provider, name } = splitModelRef(ref);
  if (!ModelRefSchema.safeParse(ref).success) {
    throw new Error(`Name the model "${ref}" as <provider>/<config>.`);
  }
  const settings = config.providers[provider];
  if (!settings) {
    const known = Object.keys(config.providers).join(', ');
    throw new Error(`Unknown chat provider "${provider}"; the configuration has ${known}.`);
  }
  const { configs, ...rest } = settings;
  const modelSettings = configs[name];
  if (!modelSettings) {
    const known = Object.keys(configs).join(', ');
    throw new Error(`Unknown model config "${name}" of provider ${provider}; it has ${known}.`);
  }
  const timeoutMs = modelSettings.timeoutMs ?? rest.timeoutMs;
  const temperature = modelSettings.temperature ?? rest.temperature;
  return { ...rest, ...modelSettings, timeoutMs, temperature, provider, name };
}

/** The value of `--<flag> <value>` on the command line, if given. */
export function commandLineArgument(
  flag: string,
  argv: readonly string[] = process.argv,
): string | undefined {
  const index = argv.indexOf(`--${flag}`);
  return index >= 0 ? argv[index + 1] : undefined;
}
