/** The chat with the AI buddy: kept in memory only, so a reload starts a new chat. */
import type { ChatResponse, ChatTurn } from '@edulab/protocol';
import { CHAT_HISTORY_MAX_TURNS, CHAT_TURN_MAX_LENGTH } from '@edulab/protocol';
import { postChatFeedback, postChatMessage } from '../chat/chat_api.js';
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
}

export interface ChatSlice {
  /** Whether the server offers the chat. */
  chatAvailable: boolean;
  chatEntries: ChatEntry[];
  /** Whether an answer is on its way. */
  chatPending: boolean;
  setChatAvailable: (available: boolean) => void;
  sendChatMessage: (text: string) => Promise<void>;
  /** Clears the chat and drops any answer still on its way. */
  startNewChat: () => void;
  rateChatAnswer: (id: number, rating: 'up' | 'down') => void;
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

export const createChatSlice: LabSlice<ChatSlice> = (set, get) => ({
  chatAvailable: false,
  chatEntries: [],
  chatPending: false,
  setChatAvailable: (chatAvailable) => set({ chatAvailable }),

  sendChatMessage: async (text) => {
    const {
      chatEntries,
      chatPending,
      configuration,
      workspaceState,
      activeExtensions,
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
      tier,
      locale,
      message: text,
      history,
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
    void postChatFeedback({ sessionId: chatSessionId(), rating });
  },
});
