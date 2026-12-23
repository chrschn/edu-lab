/** Requests to the chat buddy's API. */
import type { ChatDebugFeedback, ChatFeedback, ChatRequest, ChatResponse } from '@edulab/protocol';
import { ChatResponseSchema } from '@edulab/protocol';
import { postJson } from '../hardware/lab_server.js';
import { useLabStore } from '../store/use_lab_store.js';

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

/** Stores a rating with its reason on a dev server; whether it was stored. */
export async function postChatDebugFeedback(feedback: ChatDebugFeedback): Promise<boolean> {
  try {
    return (await postJson('/api/chat/debug/feedback', feedback)).ok;
  } catch {
    return false;
  }
}

/** How often `/api/init` is asked again while the server is unreachable. */
const INIT_RETRIES = 5;

/** The wait before the first retry; it doubles with each further one. */
const INIT_FIRST_RETRY_DELAY_MS = 500;

/** Statuses a proxy answers with while the API is down or restarting. */
const UNREACHABLE_STATUSES = new Set([502, 503, 504]);

/** Who the server offers the chat buddy to: everyone, logged-in users, or no one (null). */
export type ChatAccess = 'anonymous' | 'login';

export interface ChatAvailability {
  access: ChatAccess;
  debug: boolean;
  productionUrl?: string;
}

/** Who the server offers the chat buddy to, or null if it doesn't. */
export async function fetchChatAvailable(): Promise<ChatAvailability | null> {
  for (let attempt = 0; ; attempt++) {
    const available = await fetchChatAvailableOnce();
    // Only an unreachable server is worth asking again; its answer counts at once.
    if (available !== 'unreachable') return available;
    if (attempt >= INIT_RETRIES) return null;
    const delay = INIT_FIRST_RETRY_DELAY_MS * 2 ** attempt;
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
}

let chatAvailabilityStarted = false;

/** Loads chat availability from `/api/init` at most once (on first entry into the lab). */
export function ensureChatAvailabilityLoaded(): void {
  if (chatAvailabilityStarted) return;
  chatAvailabilityStarted = true;
  void fetchChatAvailable().then((info) => {
    const store = useLabStore.getState();
    useLabStore.setState({ chatNeedsLogin: info?.access === 'login' });
    if (info) store.setChatDebugConfig(info.debug, info.productionUrl);
    store.setChatAvailable(info !== null);
  });
}

async function fetchChatAvailableOnce(): Promise<ChatAvailability | null | 'unreachable'> {
  let response: Response;
  try {
    response = await fetch('/api/init', {
      headers: { 'Accept-Language': useLabStore.getState().locale },
    });
  } catch {
    return 'unreachable';
  }
  if (UNREACHABLE_STATUSES.has(response.status)) return 'unreachable';
  if (!response.ok) return null;
  try {
    const init: unknown = await response.json();
    if (typeof init !== 'object' || init === null || !('chat' in init)) return null;
    const chat = init.chat;
    if (
      typeof chat !== 'object' ||
      chat === null ||
      !('enabled' in chat) ||
      chat.enabled !== true
    ) {
      return null;
    }
    const access: ChatAccess = 'access' in chat && chat.access === 'login' ? 'login' : 'anonymous';
    const debug = 'debug' in chat && chat.debug === true;
    const productionUrl =
      'productionUrl' in chat && typeof chat.productionUrl === 'string'
        ? chat.productionUrl
        : undefined;
    return { access, debug, ...(productionUrl ? { productionUrl } : {}) };
  } catch {
    return null;
  }
}
