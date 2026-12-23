/** What the chat remembers for the browser tab only: the session ID, the disclaimer and the avatar. */

const SESSION_KEY = 'edu-chat-session';
const ACCEPTED_KEY = 'edu-chat-accepted';
const DEBUG_ACCEPTED_KEY = 'edu-chat-debug-accepted';
const AVATAR_KEY = 'edu-chat-avatar';

/** The pets the user can pick as avatar; emoji, drawn by the system's own font. */
export const CHAT_AVATARS = ['🐶', '🐱', '🐰', '🦊', '🐼', '🐸', '🦄', '🐨', '🦁'] as const;
export type ChatAvatar = (typeof CHAT_AVATARS)[number];

const isAvatar = (value: string | null): value is ChatAvatar =>
  CHAT_AVATARS.some((a) => a === value);

/** `sessionStorage`, or undefined where the browser refuses it, e.g. in private windows. */
function storage(): Storage | undefined {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

function read(key: string): string | null {
  try {
    return storage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    storage()?.setItem(key, value);
  } catch {
    // Without storage, the tab forgets it on reload.
  }
}

let fallbackSession: string | undefined;

/** A random ID per browser tab, only for the server's rate limits. */
export function chatSessionId(): string {
  const stored = read(SESSION_KEY);
  if (stored) return stored;
  const id = fallbackSession ?? crypto.randomUUID();
  fallbackSession = id;
  write(SESSION_KEY, id);
  return id;
}

export function chatDisclaimerAccepted(): boolean {
  return read(ACCEPTED_KEY) === 'true';
}

export function acceptChatDisclaimer(): void {
  write(ACCEPTED_KEY, 'true');
}

export function chatDebugConsentAccepted(): boolean {
  return read(DEBUG_ACCEPTED_KEY) === 'true';
}

export function acceptChatDebugConsent(): void {
  write(DEBUG_ACCEPTED_KEY, 'true');
}

export function chatAvatar(): ChatAvatar | undefined {
  const value = read(AVATAR_KEY);
  return isAvatar(value) ? value : undefined;
}

export function setChatAvatar(avatar: ChatAvatar): void {
  write(AVATAR_KEY, avatar);
}
