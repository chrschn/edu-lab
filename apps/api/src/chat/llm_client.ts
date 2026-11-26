/** A minimal client of the OpenAI-compatible chat completions API. */
import { z } from 'zod';
import type { ChatConfig } from './chat_config.js';
import type { ChatCompletionMessage } from './prompt_builder.js';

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
    private readonly provider: ChatConfig['provider'],
    private readonly apiKey: string,
  ) {
    this.name = provider.model;
  }

  async complete(messages: readonly ChatCompletionMessage[]): Promise<ChatCompletion> {
    for (let attempt = 0; ; attempt++) {
      const response = await this.post(messages);
      if (response.status >= 500 && attempt === 0) continue;
      if (!response.ok) throw new ChatModelError(`The model answered ${response.status}.`);
      const parsed = CompletionResponseSchema.safeParse(await response.json());
      if (!parsed.success) throw new ChatModelError('The model sent an unexpected answer.');
      const text = parsed.data.choices[0]?.message.content ?? '';
      return {
        text,
        inputTokens: parsed.data.usage?.prompt_tokens ?? 0,
        outputTokens: parsed.data.usage?.completion_tokens ?? 0,
      };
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
          stream: false,
        }),
        signal: AbortSignal.timeout(this.provider.timeoutMs),
      });
    } catch (error) {
      throw new ChatModelError(`The model could not be reached: ${String(error)}`);
    }
  }
}
