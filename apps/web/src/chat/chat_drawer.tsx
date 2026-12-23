/** The chat drawer: onboarding, then the chat with the AI buddy. */
import { t } from '@edulab/i18n';
import { getPlatformManifest } from '@edulab/platforms';
import type { CategoryId, ChatDebug, ChatResponse, ChatUiId } from '@edulab/protocol';
import { CHAT_BOT_NAME, CHAT_MESSAGE_MAX_LENGTH, containsPersonalData } from '@edulab/protocol';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, FormEvent, KeyboardEvent, ReactElement, ReactNode } from 'react';
import logoUrl from '../assets/edu_lab_logo.svg';
import type * as Blockly from 'blockly';
import { withLabWorkspace } from '../blockly/lab_workspace.js';
import { categoryColour, categoryName, subcategoryName } from '../blockly/toolbox_category_info.js';
import { categoryIcon, subcategoryIcon } from '../blockly/toolbox_icons.js';
import { Icon } from '../icons/icon.js';
import type { ChatEntry } from '../store/use_lab_store.js';
import { useLabStore } from '../store/use_lab_store.js';
import type { BlocksSegment } from './chat_blocks.js';
import { chatDebugOf, chatStats, chatTranscript, promptText } from './chat_debug.js';
import {
  addSnippetToWorkspace,
  renderSnippetPreview,
  showWorkspaceBlock,
  watchSnippetDrag,
} from './chat_blocks.js';
import type { ChatAvatar } from './chat_session.js';
import {
  acceptChatDebugConsent,
  acceptChatDisclaimer,
  CHAT_AVATARS,
  chatAvatar,
  chatDebugConsentAccepted,
  chatDisclaimerAccepted,
  setChatAvatar,
} from './chat_session.js';
import { CHAT_UI_ELEMENTS } from './chat_ui_elements.js';
import type { ChatUiLook } from './chat_ui_elements.js';
import { INLINE_MARK, SimpleMarkdown } from '../components/simple_markdown.js';
import './chat_drawer.css';

const NAME = { name: CHAT_BOT_NAME };

/** Switches to the program tab and runs `action` on its workspace once that is mounted. */
function onProgramWorkspace(action: (ws: Blockly.WorkspaceSvg) => void): void {
  useLabStore.getState().setActiveTab('program');
  // Leaving an invalid configuration is refused.
  if (useLabStore.getState().activeTab !== 'program') return;
  withLabWorkspace(action);
}

const STARTER_KEYS = ['CHAT_STARTER_DEBUG', 'CHAT_STARTER_HOWTO', 'CHAT_STARTER_LAB'] as const;

function BotAvatar(): ReactElement {
  return <img className="edu-chat-avatar edu-chat-avatar-bot" src={logoUrl} alt="" />;
}

/** The disclaimer to accept, then the choice of an avatar; both kept for the browser tab. */
function ChatOnboarding({
  initialAccepted,
  needsDebugConsent,
  onDone,
}: {
  initialAccepted: boolean;
  needsDebugConsent: boolean;
  onDone: (avatar: ChatAvatar) => void;
}): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const productionUrl = useLabStore((s) => s.productionUrl);
  const [accepted, setAccepted] = useState(initialAccepted);
  const [checked, setChecked] = useState(chatDisclaimerAccepted);
  const [debugChecked, setDebugChecked] = useState(false);

  if (!accepted) {
    const canContinue = checked && (!needsDebugConsent || debugChecked);
    return (
      <div className="edu-chat-onboarding">
        <BotAvatar />
        <h2>{t('CHAT_DISCLAIMER_TITLE', NAME, locale)}</h2>
        <p>{t('CHAT_DISCLAIMER_TEXT', undefined, locale)}</p>
        <label className="edu-chat-accept">
          <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
          {t('CHAT_DISCLAIMER_ACCEPT', undefined, locale)}
        </label>
        {needsDebugConsent && (
          <div className="edu-chat-debug-consent">
            <p>{t('CHAT_DEBUG_CONSENT_NOTICE', NAME, locale)}</p>
            <p>
              <a href="/privacy" target="_blank" rel="noopener">
                {t('CHAT_DEBUG_PRIVACY_LINK', undefined, locale)}
              </a>
            </p>
            <p>
              {t('CHAT_DEBUG_CONSENT_PROD_HINT', undefined, locale)}{' '}
              <a href={productionUrl} target="_blank" rel="noopener">
                {t('CHAT_DEBUG_CONSENT_PROD_LINK', undefined, locale)}
              </a>
            </p>
            <label className="edu-chat-accept">
              <input
                type="checkbox"
                checked={debugChecked}
                onChange={(e) => setDebugChecked(e.target.checked)}
              />
              {t('CHAT_DEBUG_CONSENT_ACCEPT', undefined, locale)}
            </label>
          </div>
        )}
        <button
          className="edu-tier-btn active"
          disabled={!canContinue}
          onClick={() => {
            acceptChatDisclaimer();
            if (needsDebugConsent) acceptChatDebugConsent();
            setAccepted(true);
          }}
        >
          {t('BUTTON_CONTINUE', undefined, locale)}
        </button>
      </div>
    );
  }
  return (
    <div className="edu-chat-onboarding">
      <h2>{t('CHAT_AVATAR_TITLE', undefined, locale)}</h2>
      <div className="edu-chat-avatar-choice">
        {CHAT_AVATARS.map((avatar) => (
          <button
            key={avatar}
            className="edu-chat-avatar-option"
            onClick={() => {
              setChatAvatar(avatar);
              onDone(avatar);
            }}
          >
            {avatar}
          </button>
        ))}
      </div>
    </div>
  );
}

/** A snippet's blocks, to drag into the program or add with a button. */
function ChatSnippet({ segment }: { segment: BlocksSegment }): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const blocksRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const blocks = blocksRef.current;
    const host = hostRef.current;
    if (!blocks || !host) return undefined;
    const preview = renderSnippetPreview(host, segment);
    const stopDrag = watchSnippetDrag(blocks, segment, preview);
    return () => {
      stopDrag();
      preview.dispose();
    };
  }, [segment]);
  const addLabel = t('CHAT_ADD_BLOCKS', undefined, locale);
  return (
    <div className="edu-chat-snippet">
      <button
        className="edu-icon-btn edu-chat-snippet-add"
        title={addLabel}
        aria-label={addLabel}
        onClick={() => onProgramWorkspace((ws) => addSnippetToWorkspace(segment, ws))}
      >
        <Icon name="addBlocks" />
      </button>
      <div
        ref={blocksRef}
        className="edu-chat-snippet-blocks"
        title={t('CHAT_SNIPPET_DRAG', undefined, locale)}
      >
        <div ref={hostRef} className="edu-chat-snippet-workspace" />
      </div>
    </div>
  );
}

/** The text, UI elements and block references between two snippets. */
interface InlineRun {
  text: string;
  inlines: ReactNode[];
}

function AnswerSegments({
  response,
}: {
  response: Extract<ChatResponse, { kind: 'answer' }>;
}): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const parts: Array<InlineRun | BlocksSegment> = [];
  let run: InlineRun | undefined;
  const current = () => {
    if (!run) {
      run = { text: '', inlines: [] };
      parts.push(run);
    }
    return run;
  };
  for (const segment of response.segments) {
    if (segment.kind === 'blocks') {
      parts.push(segment);
      run = undefined;
    } else if (segment.kind === 'text') {
      current().text += segment.text;
    } else {
      const r = current();
      r.text += `${INLINE_MARK}${r.inlines.length}${INLINE_MARK}`;
      r.inlines.push(
        segment.kind === 'ui' ? (
          <ChatUiRef id={segment.id} />
        ) : segment.kind === 'category' ? (
          <ChatCategoryRef category={segment.category} subcategory={segment.subcategory} />
        ) : (
          <button
            className="edu-chat-block-ref"
            title={t('CHAT_BLOCK_REF', undefined, locale)}
            onClick={() => onProgramWorkspace((ws) => showWorkspaceBlock(ws, segment.blockId))}
          >
            #{segment.ref}
          </button>
        ),
      );
    }
  }
  return (
    <>
      {parts.map((part, i) =>
        'kind' in part ? (
          <ChatSnippet key={i} segment={part} />
        ) : (
          <SimpleMarkdown key={i} text={part.text} renderInline={(index) => part.inlines[index]} />
        ),
      )}
      {response.droppedSnippet && (
        <p className="edu-chat-note">{t('CHAT_DROPPED_SNIPPET', undefined, locale)}</p>
      )}
    </>
  );
}

/** The looks drawn as their icon alone, with the label as the hint text. */
const ICON_ONLY_LOOKS: ReadonlySet<ChatUiLook> = new Set([
  'fab',
  'fab-stop',
  'fab-secondary',
  'tool',
  'save-icon',
  'saved-icon',
]);

/** The looks that put their icon after the label. */
const LABEL_FIRST_LOOKS: ReadonlySet<ChatUiLook> = new Set(['select', 'name-box']);

/** A UI element an answer points to, drawn like in the lab: a button for the tier switches. */
function ChatUiRef({ id }: { id: ChatUiId }): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const { icon, labelKey, look, tier } = CHAT_UI_ELEMENTS[id];
  const label = t(labelKey, undefined, locale);
  const className = `edu-chat-ui-ref edu-chat-ui-${look}`;
  if (tier) {
    return (
      <button
        className={`${className} edu-chat-ui-action`}
        onClick={() => useLabStore.getState().setTier(tier)}
      >
        <Icon name={icon} />
        {label}
      </button>
    );
  }
  if (ICON_ONLY_LOOKS.has(look)) {
    return (
      <span className={className} role="img" title={label} aria-label={label}>
        <Icon name={icon} />
      </span>
    );
  }
  return (
    <span className={className} aria-disabled="true">
      {!LABEL_FIRST_LOOKS.has(look) && look !== 'tab' && look !== 'link' && <Icon name={icon} />}
      {label}
      {LABEL_FIRST_LOOKS.has(look) && <Icon name={icon} />}
    </span>
  );
}

/** A toolbox category an answer points to, drawn like its toolbox button; only a label. */
function ChatCategoryRef({
  category,
  subcategory,
}: {
  category: CategoryId;
  subcategory?: string;
}): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const robot = useLabStore((s) => s.configuration.robot);
  const customCategories = getPlatformManifest(robot)?.customCategories ?? [];
  const name = categoryName(category, customCategories, locale);
  const colour: CSSProperties = {
    '--edu-category-colour': categoryColour(category, customCategories),
  };
  if (!subcategory) {
    return (
      <span className="edu-chat-category-ref" style={colour} aria-disabled="true">
        <Icon name={categoryIcon(category)} />
        {name}
      </span>
    );
  }
  // A subcategory shows its own name, as in the toolbox; its category shows on hover.
  const subName = subcategoryName(subcategory, locale);
  const path = `${name} > ${subName}`;
  return (
    <span
      className="edu-chat-category-ref"
      style={colour}
      title={path}
      aria-label={path}
      aria-disabled="true"
    >
      <Icon name={subcategoryIcon(subcategory, category)} />
      {subName}
    </span>
  );
}

/** Copies `text()` to the clipboard and shows a check for a moment. */
function CopyButton({ title, text }: { title: string; text: () => string }): ReactElement {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <button
      className="edu-icon-btn"
      title={title}
      aria-label={title}
      onClick={() => {
        navigator.clipboard.writeText(text()).then(
          () => setCopied(true),
          (error: unknown) => console.error(error),
        );
      }}
    >
      <Icon name={copied ? 'statusSuccess' : 'copy'} />
    </button>
  );
}

/** A button that shows or hides a debug panel. */
function DebugToggle({
  title,
  shown,
  onToggle,
}: {
  title: string;
  shown: boolean;
  onToggle: () => void;
}): ReactElement {
  return (
    <button
      className={`edu-icon-btn ${shown ? 'active' : ''}`}
      title={title}
      aria-label={title}
      aria-pressed={shown}
      onClick={onToggle}
    >
      <Icon name={shown ? 'close' : 'codeBlocks'} />
    </button>
  );
}

/** The chat up to `entry`, to paste into a conversation about the prompt. */
function transcriptUpTo(entry: ChatEntry): string {
  const { chatEntries, configuration, tier, locale } = useLabStore.getState();
  return chatTranscript(chatEntries, entry.id, { robot: configuration.robot, tier, locale });
}

/** The reason for a chosen rating; sending stores both with the exchange on a dev server. */
function RatingReason({
  entry,
  rating,
  sending,
  onSending,
}: {
  entry: ChatEntry;
  rating: 'up' | 'down';
  sending: boolean;
  onSending: (sending: boolean) => void;
}): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const [comment, setComment] = useState('');
  const [failed, setFailed] = useState(false);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (sending) return;
    onSending(true);
    setFailed(false);
    void useLabStore
      .getState()
      .sendChatDebugRating(entry.id, rating, comment)
      .then((stored) => {
        onSending(false);
        setFailed(!stored);
      });
  };
  const placeholder = t('CHAT_DEBUG_REASON', undefined, locale);
  const send = t('CHAT_DEBUG_REASON_SEND', undefined, locale);
  return (
    <form className="edu-chat-debug-reason-form" onSubmit={onSubmit}>
      <input
        className="edu-input"
        value={comment}
        placeholder={placeholder}
        aria-label={placeholder}
        autoFocus
        maxLength={4000}
        disabled={sending}
        onChange={(e) => setComment(e.target.value)}
      />
      <button
        type="submit"
        className="edu-icon-btn"
        title={send}
        aria-label={send}
        disabled={sending}
      >
        <Icon name="send" />
      </button>
      {failed && (
        <p className="edu-chat-debug-reason-failed" role="alert">
          {t('CHAT_DEBUG_REASON_FAILED', undefined, locale)}
        </p>
      )}
    </form>
  );
}

/** The buddy's bubble: an answer, or why there is none. */
function AssistantMessage({ entry }: { entry: ChatEntry }): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const chatDebug = useLabStore((s) => s.chatDebug);
  const [showRaw, setShowRaw] = useState(false);
  // In debug mode, a thumb only chooses the rating, which is sent with its reason.
  const [chosen, setChosen] = useState<'up' | 'down'>();
  const [sending, setSending] = useState(false);
  const response = entry.response;
  const showDebug = chatDebug || chatDebugOf(entry) !== undefined;
  let body: ReactNode;
  if (!response || response.kind === 'error') {
    const key =
      response?.code === 'disabled'
        ? 'CHAT_DISABLED'
        : response?.code === 'login_required'
          ? 'CHAT_LOGIN_REQUIRED'
          : 'CHAT_UNAVAILABLE';
    body = <p>{t(key, NAME, locale)}</p>;
  } else if (response.kind === 'rate_limited') {
    const minutes = Math.max(1, Math.ceil(response.retryAfterSeconds / 60));
    body = <p>{t('CHAT_RATE_LIMITED', { minutes }, locale)}</p>;
  } else if (response.kind === 'resting') {
    const key = response.until === 'tomorrow' ? 'CHAT_RESTING_TOMORROW' : 'CHAT_RESTING_MONTH';
    body = <p>{t(key, NAME, locale)}</p>;
  } else if (showRaw) {
    body = <pre className="edu-chat-code edu-chat-debug-text">{response.raw}</pre>;
  } else {
    body = <AnswerSegments response={response} />;
  }
  const withReason = showDebug && chatDebugOf(entry) !== undefined;
  const rating = entry.rating ?? chosen;
  const rate = (clicked: 'up' | 'down') => {
    // The same thumb again drops the choice.
    if (withReason) setChosen(chosen === clicked ? undefined : clicked);
    else useLabStore.getState().rateChatAnswer(entry.id, clicked);
  };
  return (
    <div className="edu-chat-row edu-chat-row-bot">
      <BotAvatar />
      <div className="edu-chat-bubble">
        {body}
        {(showDebug || response?.kind === 'answer') && (
          <div className="edu-chat-rating">
            {showDebug && (
              <>
                <span
                  className="edu-chat-debug-stats"
                  title={t('CHAT_DEBUG_STATS', undefined, locale)}
                >
                  {chatStats(entry)}
                </span>
                {response?.kind === 'answer' && (
                  <DebugToggle
                    title={t('CHAT_DEBUG_RAW', undefined, locale)}
                    shown={showRaw}
                    onToggle={() => setShowRaw(!showRaw)}
                  />
                )}
                <CopyButton
                  title={t('CHAT_DEBUG_COPY_CHAT', undefined, locale)}
                  text={() => transcriptUpTo(entry)}
                />
              </>
            )}
            {response?.kind === 'answer' &&
              (['up', 'down'] as const).map((thumb) => (
                <button
                  key={thumb}
                  className={`edu-icon-btn ${rating === thumb ? 'active' : ''}`}
                  disabled={entry.rating !== undefined || sending}
                  aria-pressed={rating === thumb}
                  title={t(
                    thumb === 'up' ? 'CHAT_THUMBS_UP' : 'CHAT_THUMBS_DOWN',
                    undefined,
                    locale,
                  )}
                  onClick={() => rate(thumb)}
                >
                  <Icon name={thumb === 'up' ? 'thumbUp' : 'thumbDown'} />
                </button>
              ))}
          </div>
        )}
        {withReason && entry.ratingComment && (
          <p className="edu-chat-debug-reason">{entry.ratingComment}</p>
        )}
        {withReason && !entry.rating && chosen && (
          <RatingReason entry={entry} rating={chosen} sending={sending} onSending={setSending} />
        )}
      </div>
    </div>
  );
}

/** The user's bubble; in the dev instance, with the prompt that the answer was given to. */
function UserMessage({
  entry,
  avatar,
  debug,
}: {
  entry: ChatEntry;
  avatar: ChatAvatar;
  debug: ChatDebug | undefined;
}): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const chatDebug = useLabStore((s) => s.chatDebug);
  const [showPrompt, setShowPrompt] = useState(false);
  return (
    <>
      <div className="edu-chat-row edu-chat-row-user">
        {chatDebug && debug && (
          <div className="edu-chat-debug-tools">
            <DebugToggle
              title={t('CHAT_DEBUG_PROMPT', undefined, locale)}
              shown={showPrompt}
              onToggle={() => setShowPrompt(!showPrompt)}
            />
            <CopyButton
              title={t('CHAT_DEBUG_COPY_PROMPT', undefined, locale)}
              text={() => promptText(debug)}
            />
          </div>
        )}
        <div className="edu-chat-bubble">{entry.text}</div>
        <span className="edu-chat-avatar" role="img" aria-label={t('CHAT_YOU', undefined, locale)}>
          {avatar}
        </span>
      </div>
      {showPrompt && debug && (
        <pre className="edu-chat-code edu-chat-debug-text edu-chat-debug-prompt">
          {promptText(debug)}
        </pre>
      )}
    </>
  );
}

function ChatView({
  avatar,
  onChangeAvatar,
}: {
  avatar: ChatAvatar;
  onChangeAvatar: () => void;
}): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const entries = useLabStore((s) => s.chatEntries);
  const pending = useLabStore((s) => s.chatPending);
  const [draft, setDraft] = useState('');
  const [piiWarning, setPiiWarning] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [entries.length, pending]);

  const send = (text: string, confirmed = false) => {
    const message = text.trim();
    if (message === '' || pending) return;
    // Obvious personal data gets a warning first; the server removes it too.
    if (!confirmed && containsPersonalData(message)) {
      setPiiWarning(true);
      return;
    }
    setPiiWarning(false);
    setDraft('');
    void useLabStore.getState().sendChatMessage(message);
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    send(draft);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send(draft);
    }
  };

  return (
    <div className="edu-chat">
      <div className="edu-chat-header">
        <button
          type="button"
          className="edu-chat-avatar-btn"
          title={t('CHAT_AVATAR_TITLE', undefined, locale)}
          aria-label={t('CHAT_AVATAR_TITLE', undefined, locale)}
          onClick={onChangeAvatar}
        >
          <BotAvatar />
        </button>
        <strong>{CHAT_BOT_NAME}</strong>
        <button
          className="edu-icon-btn edu-chat-new"
          title={t('CHAT_NEW', undefined, locale)}
          aria-label={t('CHAT_NEW', undefined, locale)}
          disabled={entries.length === 0 || pending}
          onClick={() => useLabStore.getState().startNewChat()}
        >
          <Icon name="newChat" />
        </button>
      </div>
      <div ref={listRef} className="edu-chat-messages" aria-live="polite">
        {entries.length === 0 && (
          <div className="edu-chat-starters">
            {STARTER_KEYS.map((key) => (
              <button
                key={key}
                className="edu-chat-starter"
                onClick={() => send(t(key, undefined, locale))}
              >
                {t(key, undefined, locale)}
              </button>
            ))}
          </div>
        )}
        {entries.map((entry, i) =>
          entry.role === 'user' ? (
            <UserMessage
              key={entry.id}
              entry={entry}
              avatar={avatar}
              debug={chatDebugOf(entries[i + 1])}
            />
          ) : (
            <AssistantMessage key={entry.id} entry={entry} />
          ),
        )}
        {pending && (
          <div className="edu-chat-row edu-chat-row-bot">
            <BotAvatar />
            <div
              className="edu-chat-bubble edu-chat-typing"
              aria-label={t('CHAT_TYPING', NAME, locale)}
            >
              <span />
              <span />
              <span />
            </div>
          </div>
        )}
      </div>
      {piiWarning && (
        <div className="edu-chat-warning" role="alert">
          <Icon name="statusWarning" />
          <span>{t('CHAT_PII_WARNING', undefined, locale)}</span>
          <button className="edu-tier-btn" onClick={() => setPiiWarning(false)}>
            {t('CHAT_PII_EDIT', undefined, locale)}
          </button>
          <button className="edu-tier-btn" onClick={() => send(draft, true)}>
            {t('CHAT_PII_SEND', undefined, locale)}
          </button>
        </div>
      )}
      <form className="edu-chat-input" onSubmit={onSubmit}>
        <textarea
          value={draft}
          maxLength={CHAT_MESSAGE_MAX_LENGTH}
          rows={2}
          placeholder={t('CHAT_INPUT_PLACEHOLDER', NAME, locale)}
          onChange={(e) => {
            setDraft(e.target.value);
            setPiiWarning(false);
          }}
          onKeyDown={onKeyDown}
        />
        <button
          type="submit"
          className="edu-icon-btn"
          disabled={pending || draft.trim() === ''}
          title={t('CHAT_SEND', undefined, locale)}
          aria-label={t('CHAT_SEND', undefined, locale)}
        >
          <Icon name="send" />
        </button>
      </form>
    </div>
  );
}

/** "Chat" drawer: the AI buddy, after the disclaimer and the choice of an avatar. */
export function ChatDrawer(): ReactElement {
  const chatDebug = useLabStore((s) => s.chatDebug);
  const [disclaimerAccepted, setDisclaimerAccepted] = useState(chatDisclaimerAccepted);
  const [debugConsentAccepted, setDebugConsentAccepted] = useState(chatDebugConsentAccepted);
  const accepted = disclaimerAccepted && (!chatDebug || debugConsentAccepted);
  const [avatar, setAvatar] = useState(() => (accepted ? chatAvatar() : undefined));
  const [pickingAvatar, setPickingAvatar] = useState(false);

  if (!accepted || !avatar || pickingAvatar) {
    return (
      <ChatOnboarding
        initialAccepted={accepted}
        needsDebugConsent={chatDebug && !debugConsentAccepted}
        onDone={(next) => {
          setDisclaimerAccepted(true);
          if (chatDebug) setDebugConsentAccepted(true);
          setAvatar(next);
          setPickingAvatar(false);
        }}
      />
    );
  }
  return <ChatView avatar={avatar} onChangeAvatar={() => setPickingAvatar(true)} />;
}
