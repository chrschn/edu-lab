/** The chat's log lines: metadata only, never the content of messages. */
import type { ChatCurrency } from '@edulab/protocol';

export type ChatLogEntry =
  | {
      event: 'chat_request';
      outcome: 'answer' | 'rate_limited' | 'resting' | 'unavailable' | 'login_required';
      model: string;
      promptVersion: string;
      /** A hash of the session ID, to tell sessions apart in the logs. */
      session: string;
      inputTokens: number;
      /** The input tokens read from the provider's cache, a part of `inputTokens`. */
      cachedInputTokens: number;
      outputTokens: number;
      /** The price of the tokens at the time of the request. */
      cost: number;
      currency: ChatCurrency;
      latencyMs: number;
      reasked: boolean;
      droppedSnippet: boolean;
    }
  | { event: 'chat_budget'; share: number; monthTokens: number }
  | { event: 'chat_error'; message: string };

export type ChatRequestLogEntry = Extract<ChatLogEntry, { event: 'chat_request' }>;

export type ChatLog = (entry: ChatLogEntry) => void;

/** Writes each entry as one JSON line. */
export const consoleChatLog: ChatLog = (entry) => {
  console.log(JSON.stringify(entry));
};
