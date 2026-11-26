/** Requests to the chat buddy's API. */
import type { ChatFeedback, ChatRequest, ChatResponse } from '@edulab/protocol';
import { ChatResponseSchema } from '@edulab/protocol';
import { postJson } from '../hardware/lab_server.js';

const UNAVAILABLE: ChatResponse = { kind: 'error', code: 'unavailable' };

/** The answer to a message; any failure reads as the buddy being unavailable. */
export async function postChatMessage(request: ChatRequest): Promise<ChatResponse> {
  try {
    const response = await postJson('/api/chat', request);
    if (!response.ok) return UNAVAILABLE;
    const parsed = ChatResponseSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : UNAVAILABLE;
  } catch {
    return UNAVAILABLE;
  }
}

export async function postChatFeedback(feedback: ChatFeedback): Promise<void> {
  try {
    await postJson('/api/chat/feedback', feedback);
  } catch {
    // A lost rating doesn't matter.
  }
}

/** Whether the server offers the chat buddy. */
export async function fetchChatAvailable(): Promise<boolean> {
  try {
    const response = await fetch('/api/init');
    if (!response.ok) return false;
    const init: unknown = await response.json();
    if (typeof init !== 'object' || init === null || !('chat' in init)) return false;
    const chat = init.chat;
    return typeof chat === 'object' && chat !== null && 'enabled' in chat && chat.enabled === true;
  } catch {
    return false;
  }
}
