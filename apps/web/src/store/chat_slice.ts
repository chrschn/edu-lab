/** The chat with the AI buddy: kept in memory only, so a reload starts a new chat. */
import type { ChatResponse, ChatTurn } from '@edulab/protocol';
import { CHAT_HISTORY_MAX_TURNS, CHAT_TURN_MAX_LENGTH } from '@edulab/protocol';
import { postChatDebugFeedback, postChatFeedback, postChatMessage } from '../chat/chat_api.js';
import { chatDebugOf, chatTranscript } from '../chat/chat_debug.js';
import { chatSessionId } from '../chat/chat_session.js';
import type { LabSlice } from './lab_state.js';

export interface ChatEntry {
  id: number;
  role: 'user' | 'assistant';
  /** The user's message. */
  text?: string;
  /** The server's answer. */
  response?: ChatResponse;
  rating?: 'up' | 'down';
  /** Milliseconds from sending the message to the server's answer. */
  rttMs?: number;
  /** The reason given for the rating (dev only). */
  ratingComment?: string;
}

export interface ChatSlice {
  /** Whether the server offers the chat. */
  chatAvailable: boolean;
  /** Whether it offers the chat only to logged-in users. */
  chatNeedsLogin: boolean;
  /** Whether the server runs in chat debug mode (test instance). */
  chatDebug: boolean;
  /** Regular production EDU Lab URL linked from test-instance notices. */
  productionUrl: string;
  chatEntries: ChatEntry[];
  /** Whether an answer is on its way. */
  chatPending: boolean;
  setChatAvailable: (available: boolean) => void;
  setChatDebugConfig: (debug: boolean, productionUrl?: string) => void;
  sendChatMessage: (text: string) => Promise<void>;
  /** Clears the chat and drops any answer still on its way. */
  startNewChat: () => void;
  /** Counts a rating; an answer is rated once. */
  rateChatAnswer: (id: number, rating: 'up' | 'down') => void;
  /**
   * Stores a rating and its reason with the exchange on a dev server, then counts it; whether it
   * was stored. Only a stored rating counts, so it can be changed until then.
   */
  sendChatDebugRating: (id: number, rating: 'up' | 'down', comment: string) => Promise<boolean>;
}

let nextEntryId = 1;
/** Counts the chats, so an answer to an earlier chat isn't added to the current one. */
let chatGeneration = 0;

/** The earlier messages to send along: the user's texts and the answers as the model wrote them. */
function historyOf(entries: readonly ChatEntry[]): ChatTurn[] {
  const turns = entries.flatMap((entry): ChatTurn[] => {
    if (entry.role === 'user' && entry.text) return [{ role: 'user', text: entry.text }];
    if (entry.response?.kind === 'answer') {
      // The model's answer has no length limit, but each turn of the history has one.
      return [{ role: 'assistant', text: entry.response.raw.slice(0, CHAT_TURN_MAX_LENGTH) }];
    }
    return [];
  });
  return turns.slice(-CHAT_HISTORY_MAX_TURNS * 2);
}

const DEFAULT_PRODUCTION_URL = 'https://lab.example.org';

export const createChatSlice: LabSlice<ChatSlice> = (set, get) => ({
  chatAvailable: false,
  chatNeedsLogin: false,
  chatDebug: false,
  productionUrl: DEFAULT_PRODUCTION_URL,
  chatEntries: [],
  chatPending: false,
  setChatAvailable: (chatAvailable) => set({ chatAvailable }),
  setChatDebugConfig: (chatDebug, productionUrl) =>
    set((state) => ({ chatDebug, productionUrl: productionUrl ?? state.productionUrl })),

  sendChatMessage: async (text) => {
    const {
      chatDebug,
      chatEntries,
      chatPending,
      configuration,
      workspaceState,
      activeExtensions,
      neuralNetwork,
      tier,
      locale,
    } = get();
    if (chatPending) return;
    const generation = chatGeneration;
    const history = historyOf(chatEntries);
    set({
      chatEntries: [...chatEntries, { id: nextEntryId++, role: 'user', text }],
      chatPending: true,
    });
    const sent = performance.now();
    const response = await postChatMessage({
      sessionId: chatSessionId(),
      configuration,
      program: workspaceState,
      activeExtensions,
      // The network only costs tokens while the program can use it.
      ...(activeExtensions.includes('nn') && { neuralNetwork }),
      tier,
      locale,
      message: text,
      history,
      ...(chatDebug && { debugConsent: true }),
    });
    if (generation !== chatGeneration) return;
    const rttMs = Math.round(performance.now() - sent);
    set((state) => ({
      chatEntries: [
        ...state.chatEntries,
        { id: nextEntryId++, role: 'assistant', response, rttMs },
      ],
      chatPending: false,
    }));
  },

  startNewChat: () => {
    chatGeneration++;
    set({ chatEntries: [], chatPending: false });
  },

  rateChatAnswer: (id, rating) => {
    const entry = get().chatEntries.find((e) => e.id === id);
    if (!entry || entry.rating) return;
    set((state) => ({
      chatEntries: state.chatEntries.map((e) => (e.id === id ? { ...e, rating } : e)),
    }));
    if (entry.response?.kind === 'answer') {
      void postChatFeedback({ answerId: entry.response.answerId, rating });
    }
  },

  sendChatDebugRating: async (id, rating, comment) => {
    const { chatEntries, configuration, tier, locale } = get();
    const entry = chatEntries.find((e) => e.id === id);
    const exchangeId = chatDebugOf(entry)?.exchangeId;
    if (!entry || entry.rating || !exchangeId) return false;
    const reason = comment.trim() || undefined;
    const rated = { ...entry, rating, ratingComment: reason };
    // The copied chat has the rating and the reason, as it will show once they're stored.
    const withRating = chatEntries.map((e) => (e.id === id ? rated : e));
    const stored = await postChatDebugFeedback({
      exchangeId,
      rating,
      comment: reason,
      transcript: chatTranscript(withRating, id, { robot: configuration.robot, tier, locale }),
      rttMs: entry.rttMs,
    });
    if (!stored || get().chatEntries.find((e) => e.id === id)?.rating) return stored;
    set((state) => ({
      chatEntries: state.chatEntries.map((e) => (e.id === id ? rated : e)),
    }));
    if (entry.response?.kind === 'answer') {
      void postChatFeedback({ answerId: entry.response.answerId, rating });
    }
    return true;
  },
});
