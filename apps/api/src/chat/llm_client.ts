/** A minimal client of the OpenAI-compatible chat completions API. */
import { z } from 'zod';
import type { ModelConfig, ModelPrice } from './chat_config.js';
import type { ChatCompletionMessage } from './prompt_builder.js';
import { estimateTokens } from './prompt_builder.js';

export interface ChatCompletion {
  text: string;
  inputTokens: number;
  /** The input tokens read from the provider's cache, if it reports them. */
  cachedInputTokens?: number;
  outputTokens: number;
}

/** A model that completes a conversation; a test stands in for the real one. */
export interface ChatModel {
  readonly name: string;
  readonly price: ModelPrice;
  complete(messages: readonly ChatCompletionMessage[]): Promise<ChatCompletion>;
}

/** The model could not be reached or answered with an error. */
export class ChatModelError extends Error {}

const CompletionResponseSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })).min(1),
  usage: z
    .object({
      prompt_tokens: z.number(),
      completion_tokens: z.number(),
      prompt_tokens_details: z.object({ cached_tokens: z.number().nullish() }).nullish(),
      // Melious also reports the cache hits outside the details.
      cached_tokens: z.number().nullish(),
    })
    .optional(),
});

const ErrorResponseSchema = z.object({ error: z.object({ message: z.string() }) });

/** Calls `<baseUrl>/chat/completions`, retrying once if the server fails. */
export class OpenAiCompatibleModel implements ChatModel {
  readonly name: string;
  readonly price: ModelPrice;

  constructor(
    private readonly config: ModelConfig,
    private readonly apiKey: string,
  ) {
    this.name = config.name;
    const { currency, inputCostPerMillion, outputCostPerMillion, cachedInputCostPerMillion } =
      config;
    this.price = {
      currency,
      inputCostPerMillion,
      outputCostPerMillion,
      ...(cachedInputCostPerMillion !== undefined && { cachedInputCostPerMillion }),
    };
  }

  async complete(messages: readonly ChatCompletionMessage[]): Promise<ChatCompletion> {
    for (let attempt = 0; ; attempt++) {
      const response = await this.post(messages);
      if (response.status >= 500 && attempt === 0) continue;
      if (!response.ok) {
        const reason = await this.errorMessage(response);
        throw new ChatModelError(`The model answered ${response.status}${reason}.`);
      }
      const parsed = CompletionResponseSchema.safeParse(await this.json(response));
      if (!parsed.success) throw new ChatModelError('The model sent an unexpected answer.');
      const text = parsed.data.choices[0]?.message.content ?? '';
      const { usage } = parsed.data;
      const cachedInputTokens =
        usage?.prompt_tokens_details?.cached_tokens ?? usage?.cached_tokens ?? undefined;
      // Without the provider's count, the budget still counts an estimate.
      return {
        ...(cachedInputTokens !== undefined && { cachedInputTokens }),
        text,
        inputTokens:
          usage?.prompt_tokens ?? estimateTokens(messages.map((m) => m.content).join('')),
        outputTokens: usage?.completion_tokens ?? estimateTokens(text),
      };
    }
  }

  /** The provider's reason in an error response, as `: <reason>`, or nothing. */
  private async errorMessage(response: Response): Promise<string> {
    const body: unknown = await response.json().catch(() => undefined);
    const parsed = ErrorResponseSchema.safeParse(body);
    return parsed.success ? `: ${parsed.data.error.message.slice(0, 200).replace(/\.$/, '')}` : '';
  }

  /** The body as JSON; e.g. a proxy's HTML error page is the model's error. */
  private async json(response: Response): Promise<unknown> {
    try {
      return await response.json();
    } catch {
      throw new ChatModelError('The model sent an answer that is not JSON.');
    }
  }

  private async post(messages: readonly ChatCompletionMessage[]): Promise<Response> {
    try {
      return await fetch(`${this.config.baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify({
          model: this.config.model,
          messages,
          temperature: this.config.temperature,
          max_tokens: this.config.maxOutputTokens,
          ...(this.config.reasoningEffort && {
            reasoning_effort: this.config.reasoningEffort,
          }),
          stream: false,
        }),
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });
    } catch (error) {
      throw new ChatModelError(`The model could not be reached: ${String(error)}`);
    }
  }
}
