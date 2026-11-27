/** The chat's debug tools of the dev instance: the raw answers, the prompt and the token counts. */
import type { ChatDebug, ChatResponse, Tier } from '@edulab/protocol';
import { CHAT_BOT_NAME } from '@edulab/protocol';
import type { ChatEntry } from '../store/use_lab_store.js';

/** Whether the debug tools are shown: only in Vite's dev server. */
export const CHAT_DEBUG = import.meta.env.DEV;

export interface ChatDebugContext {
  robot: string;
  tier: Tier;
  locale: string;
}

/** The answer as the model wrote it, or why there is none. */
function answerText(response: ChatResponse | undefined): string {
  if (!response) return '(no answer)';
  switch (response.kind) {
    case 'answer':
      return response.raw;
    case 'error':
      return `(no answer: ${response.code})`;
    case 'rate_limited':
      return `(no answer: rate limited for ${response.retryAfterSeconds} s)`;
    case 'resting':
      return `(no answer: resting until ${response.until})`;
  }
}

/** The prompt and tokens of an answer, if the server sent them (dev only). */
export const chatDebugOf = (entry: ChatEntry | undefined): ChatDebug | undefined =>
  entry?.response?.kind === 'answer' ? entry.response.debug : undefined;

/** The answer's token counts and round trip time, e.g. `1234 in · 210 out · 1530 ms`. */
export function chatStats(entry: ChatEntry): string {
  const debug = chatDebugOf(entry);
  return [
    ...(debug ? [`${debug.inputTokens} in`, `${debug.outputTokens} out`] : []),
    ...(entry.rttMs === undefined ? [] : [`${entry.rttMs} ms`]),
  ].join(' · ');
}

/**
 * The chat up to and including the entry `lastId` as plain text, to paste into a conversation
 * about the prompt: the lab's state, then each message under a `=== User ===` or `=== Eddi ===`
 * line, the answers as the model wrote them.
 */
export function chatTranscript(
  entries: readonly ChatEntry[],
  lastId: number,
  context: ChatDebugContext,
): string {
  const end = entries.findIndex((e) => e.id === lastId);
  const shown = end < 0 ? entries : entries.slice(0, end + 1);
  const debug = shown
    .map(chatDebugOf)
    .reverse()
    .find((d) => d !== undefined);
  const header = [
    `EDU Lab chat: robot ${context.robot}, tier ${context.tier}, locale ${context.locale}`,
    ...(debug ? [`, model ${debug.model}, prompt version ${debug.promptVersion}`] : []),
  ].join('');
  const messages = shown.map((entry) => {
    if (entry.role === 'user') return `=== User ===\n${entry.text ?? ''}`;
    const meta = [
      chatStats(entry),
      chatDebugOf(entry)?.reasked ? 're-asked' : '',
      entry.rating ? `rated ${entry.rating}` : '',
      entry.ratingComment ? `reason: ${entry.ratingComment}` : '',
    ]
      .filter(Boolean)
      .join(', ');
    return `=== ${CHAT_BOT_NAME} ===\n${answerText(entry.response)}${meta && `\n[${meta}]`}`;
  });
  return [header, ...messages].join('\n\n');
}

/** The prompt's messages as plain text, each under a `=== <role> ===` line. */
export function promptText(debug: ChatDebug): string {
  return debug.messages.map((m) => `=== ${m.role} ===\n${m.content}`).join('\n\n');
}
