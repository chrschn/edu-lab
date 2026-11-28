/** A minimal client of the OpenAI-compatible chat completions API. */
import { z } from 'zod';
import type { ChatProvider } from './chat_config.js';
import type { ChatCompletionMessage } from './prompt_builder.js';
import { estimateTokens } from './prompt_builder.js';

export interface ChatCompletion {
  text: string;
  inputTokens: number;
  outputTokens: number;
}

/** A model that completes a conversation; a test stands in for the real one. */
export interface ChatModel {
  readonly name: string;
  complete(messages: readonly ChatCompletionMessage[]): Promise<ChatCompletion>;
}

/** The model could not be reached or answered with an error. */
export class ChatModelError extends Error {}

const CompletionResponseSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })).min(1),
  usage: z.object({ prompt_tokens: z.number(), completion_tokens: z.number() }).optional(),
});

/** Calls `<baseUrl>/chat/completions`, retrying once if the server fails. */
export class OpenAiCompatibleModel implements ChatModel {
  readonly name: string;

  constructor(
    private readonly provider: ChatProvider,
    private readonly apiKey: string,
  ) {
    this.name = provider.model;
  }

  async complete(messages: readonly ChatCompletionMessage[]): Promise<ChatCompletion> {
    for (let attempt = 0; ; attempt++) {
      const response = await this.post(messages);
      if (response.status >= 500 && attempt === 0) continue;
      if (!response.ok) throw new ChatModelError(`The model answered ${response.status}.`);
      const parsed = CompletionResponseSchema.safeParse(await this.json(response));
      if (!parsed.success) throw new ChatModelError('The model sent an unexpected answer.');
      const text = parsed.data.choices[0]?.message.content ?? '';
      const { usage } = parsed.data;
      // Without the provider's count, the budget still counts an estimate.
      return {
        text,
        inputTokens:
          usage?.prompt_tokens ?? estimateTokens(messages.map((m) => m.content).join('')),
        outputTokens: usage?.completion_tokens ?? estimateTokens(text),
      };
    }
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
      return await fetch(`${this.provider.baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify({
          model: this.provider.model,
          messages,
          temperature: this.provider.temperature,
          max_tokens: this.provider.maxOutputTokens,
          ...(this.provider.reasoningEffort && {
            reasoning_effort: this.provider.reasoningEffort,
          }),
          stream: false,
        }),
        signal: AbortSignal.timeout(this.provider.timeoutMs),
      });
    } catch (error) {
      throw new ChatModelError(`The model could not be reached: ${String(error)}`);
    }
  }
}
