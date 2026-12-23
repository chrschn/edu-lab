// @vitest-environment jsdom
import { STANDARD_CATEGORY_COLORS } from '@edulab/blocks';
import type { ChatRequest, ChatResponse } from '@edulab/protocol';
import { CHAT_TURN_MAX_LENGTH, ChatRequestSchema } from '@edulab/protocol';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatDrawer } from '../chat/chat_drawer.js';
import { useLabStore } from '../store/use_lab_store.js';

// Tells React that `act` drives the rendering.
Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

let container: HTMLDivElement;
let root: Root;
let requests: ChatRequest[];
let answers: ChatResponse[];

const EXCHANGE_ID = '0b7e4c3a-5d2f-4e1a-9c8b-7a6f5e4d3c2b';
const ANSWER_ID = '11111111-2222-4333-8444-555555555555';

function render(): void {
  act(() => root.render(<ChatDrawer />));
}

function button(text: string): HTMLButtonElement {
  const found = [...container.querySelectorAll('button')].find((b) => b.textContent === text);
  if (!found) throw new Error(`No button "${text}"`);
  return found;
}

async function click(element: HTMLElement): Promise<void> {
  await act(async () => {
    element.click();
    await Promise.resolve();
  });
}

/** Types into the message field and presses Enter. */
async function type(text: string): Promise<void> {
  const field = container.querySelector('textarea');
  if (!field) throw new Error('No message field');
  await act(async () => {
    // React tracks the value it set; the prototype's setter changes it as typing does.
    Reflect.set(HTMLTextAreaElement.prototype, 'value', text, field);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** Passes the disclaimer (and debug consent when enabled) and picks the first avatar. */
async function onboard(): Promise<void> {
  render();
  const checkboxes = [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
  if (checkboxes.length === 0) throw new Error('No checkbox');
  for (const checkbox of checkboxes) {
    if (!checkbox.checked) await click(checkbox);
  }
  await click(button('Continue'));
  await click(button('🐶'));
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  sessionStorage.clear();
  requests = [];
  answers = [];
  useLabStore.setState({
    chatEntries: [],
    chatPending: false,
    chatDebug: false,
    productionUrl: 'https://lab.example.org',
    locale: 'en',
  });
  vi.stubGlobal(
    'fetch',
    vi.fn((_url: string, init?: RequestInit) => {
      const body: unknown = JSON.parse(typeof init?.body === 'string' ? init.body : '{}');
      requests.push(ChatRequestSchema.parse(body));
      const answer = answers.shift() ?? { kind: 'error', code: 'unavailable' };
      return Promise.resolve(new Response(JSON.stringify(answer), { status: 200 }));
    }),
  );
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('chat drawer', () => {
  it('asks to accept the disclaimer and pick an avatar first, then offers starter prompts', async () => {
    render();
    expect(container.textContent).toContain('I am a computer program, not a human.');
    expect(button('Continue').disabled).toBe(true);
    await onboard();
    expect(container.textContent).toContain("Why doesn't my program work?");
    // The tab remembers the onboarding.
    act(() => root.unmount());
    root = createRoot(container);
    render();
    expect(container.querySelector('textarea')).not.toBeNull();
  });

  it('sends the program and the history, and shows answers with markdown and UI elements', async () => {
    await onboard();
    answers.push({
      kind: 'answer',
      answerId: ANSWER_ID,
      raw: 'Use **share**',
      droppedSnippet: false,
      segments: [
        { kind: 'text', text: 'Use **this** button: ' },
        { kind: 'ui', id: 'share_program' },
      ],
    });
    await type('How do I share?');
    expect(requests[0]).toMatchObject({ message: 'How do I share?', locale: 'en', history: [] });
    expect(requests[0]?.program.blocks.blocks[0]?.type).toBe('robControls_start');
    expect(container.querySelector('.edu-chat-bubble strong')?.textContent).toBe('this');
    expect(container.querySelector('.edu-chat-ui-ref')?.getAttribute('aria-label')).toBe(
      'Share program as link',
    );

    answers.push({ kind: 'rate_limited', retryAfterSeconds: 90 });
    await type('And then?');
    expect(requests[1]?.history).toEqual([
      { role: 'user', text: 'How do I share?' },
      { role: 'assistant', text: 'Use **share**' },
    ]);
    expect(container.textContent).toContain('I need a short break. Try again in 2 min!');
  });

  it('requires 16+ evaluation consent with a prod link when chatDebug is enabled', async () => {
    useLabStore.setState({ chatDebug: true, productionUrl: 'https://prod.example.org' });
    render();
    const checkboxes = [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    expect(checkboxes).toHaveLength(2);
    const prodLink = container.querySelector<HTMLAnchorElement>(
      '.edu-chat-debug-consent a[href="https://prod.example.org"]',
    );
    expect(prodLink?.textContent).toBe('Open regular EDU Lab');
    const privacyLink = container.querySelector<HTMLAnchorElement>(
      '.edu-chat-debug-consent a[href="/privacy"]',
    );
    expect(privacyLink).not.toBeNull();

    await click(checkboxes[0]);
    expect(button('Continue').disabled).toBe(true);
    await click(checkboxes[1]);
    expect(button('Continue').disabled).toBe(false);
    await click(button('Continue'));
    await click(button('🐶'));
    await type('Hello');
    expect(requests[0]?.debugConsent).toBe(true);
  });

  it('shows the raw answer, the prompt and the token counts, and copies the chat', async () => {
    useLabStore.setState({ chatDebug: true });
    const copied: string[] = [];
    vi.stubGlobal('navigator', {
      clipboard: { writeText: (text: string) => Promise.resolve(void copied.push(text)) },
    });
    await onboard();
    answers.push({
      kind: 'answer',
      answerId: ANSWER_ID,
      raw: 'Use [[ui:share_program]]',
      droppedSnippet: false,
      segments: [
        { kind: 'text', text: 'Use ' },
        { kind: 'ui', id: 'share_program' },
      ],
      debug: {
        exchangeId: EXCHANGE_ID,
        model: 'test-model',
        promptVersion: 'v1',
        messages: [
          { role: 'system', content: 'You are Eddi.' },
          { role: 'user', content: 'How do I share?' },
        ],
        inputTokens: 1234,
        cachedInputTokens: 800,
        outputTokens: 56,
        cost: 0.00014,
        currency: 'EUR',
        reasked: false,
      },
    });
    await type('How do I share?');
    expect(container.querySelector('.edu-chat-debug-stats')?.textContent).toMatch(
      /^1234 in \(800 cached\) · 56 out · 0.00014€ · \d+ ms$/,
    );

    const titled = (title: string) => {
      const found = container.querySelector<HTMLButtonElement>(`button[title="${title}"]`);
      if (!found) throw new Error(`No button "${title}"`);
      return found;
    };
    await click(titled('Show the raw answer'));
    expect(container.querySelector('.edu-chat-row-bot pre')?.textContent).toBe(
      'Use [[ui:share_program]]',
    );
    await click(titled('Show the prompt'));
    expect(container.querySelector('.edu-chat-debug-prompt')?.textContent).toBe(
      '=== system ===\nYou are Eddi.\n\n=== user ===\nHow do I share?',
    );

    await click(titled('Copy the chat up to here'));
    expect(copied[0]).toMatch(
      /^EDU Lab chat: robot \S+, tier \w+, locale en, model test-model, prompt version v1\n\n=== User ===\nHow do I share\?\n\n=== Eddi ===\nUse \[\[ui:share_program\]\]\n\[1234 in \(800 cached\) · 56 out · 0.00014€ · \d+ ms\]$/,
    );
  });

  it('sends a chosen rating with its reason, then keeps it', async () => {
    useLabStore.setState({ chatDebug: true });
    await onboard();
    answers.push({
      kind: 'answer',
      answerId: ANSWER_ID,
      raw: 'Hi',
      droppedSnippet: false,
      segments: [{ kind: 'text', text: 'Hi' }],
      debug: {
        exchangeId: EXCHANGE_ID,
        model: 'test-model',
        promptVersion: 'v1',
        messages: [],
        inputTokens: 1,
        cachedInputTokens: 0,
        outputTokens: 1,
        cost: 0,
        currency: 'EUR',
        reasked: false,
      },
    });
    await type('Hello');
    const posted: Array<{ url: string; body: unknown }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        posted.push({ url, body: JSON.parse(typeof init?.body === 'string' ? init.body : '{}') });
        return Promise.resolve(new Response(null, { status: 204 }));
      }),
    );
    const form = () => container.querySelector('.edu-chat-debug-reason-form');
    const thumb = (title: string) => {
      const found = container.querySelector<HTMLButtonElement>(`button[title="${title}"]`);
      if (!found) throw new Error(`No button "${title}"`);
      return found;
    };
    expect(form()).toBeNull();
    // A thumb only chooses the rating: the same one again drops it, the other one changes it.
    await click(thumb('Not helpful'));
    expect(form()).not.toBeNull();
    await click(thumb('Not helpful'));
    expect(form()).toBeNull();
    await click(thumb('Helpful'));
    await click(thumb('Not helpful'));
    expect(thumb('Not helpful').getAttribute('aria-pressed')).toBe('true');
    expect(thumb('Helpful').getAttribute('aria-pressed')).toBe('false');
    expect(posted).toEqual([]);

    const field = container.querySelector<HTMLInputElement>('.edu-chat-debug-reason-form input');
    if (!field) throw new Error('No reason field');
    await act(async () => {
      Reflect.set(HTMLInputElement.prototype, 'value', 'Too short', field);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(thumb('Send the rating'));
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(posted.map((p) => p.url)).toEqual(['/api/chat/debug/feedback', '/api/chat/feedback']);
    expect(posted[1]?.body).toEqual({ answerId: ANSWER_ID, rating: 'down' });
    expect(posted[0]?.body).toMatchObject({
      exchangeId: EXCHANGE_ID,
      rating: 'down',
      comment: 'Too short',
    });
    expect(JSON.stringify(posted[0]?.body)).toContain(
      '=== User ===\\nHello\\n\\n=== Eddi ===\\nHi\\n[1 in · 1 out · ',
    );
    expect(JSON.stringify(posted[0]?.body)).toContain('rated down, reason: Too short]');
    expect(container.querySelector('.edu-chat-debug-reason')?.textContent).toBe('Too short');
    expect(form()).toBeNull();
    // A sent rating is final.
    expect(thumb('Not helpful').disabled).toBe(true);
    expect(thumb('Helpful').disabled).toBe(true);
  });

  it('shows UI elements and block references inside bold and code', async () => {
    await onboard();
    answers.push({
      kind: 'answer',
      answerId: ANSWER_ID,
      raw: 'Press **[[ui:share_program]]**, see `[[block:2]]`',
      droppedSnippet: false,
      segments: [
        { kind: 'text', text: 'Press **' },
        { kind: 'ui', id: 'share_program' },
        { kind: 'text', text: '**, see `' },
        { kind: 'block_ref', ref: 2, blockId: 'stop' },
        { kind: 'text', text: '`' },
      ],
    });
    await type('How do I share?');
    const bubble = container.querySelectorAll('.edu-chat-bubble')[1];
    expect(bubble?.textContent).not.toContain('\u0000');
    expect(bubble?.querySelector('strong .edu-chat-ui-ref')?.getAttribute('title')).toBe(
      'Share program as link',
    );
    expect(bubble?.querySelector('.edu-chat-block-ref')?.textContent).toBe('#2');
  });

  it('shows toolbox categories as labels in their colour', async () => {
    await onboard();
    answers.push({
      kind: 'answer',
      answerId: ANSWER_ID,
      raw: 'See [[cat:ACTION]] and [[cat:ACTION/DRIVE]]',
      droppedSnippet: false,
      segments: [
        { kind: 'text', text: 'See ' },
        { kind: 'category', category: 'ACTION' },
        { kind: 'text', text: ' and ' },
        { kind: 'category', category: 'ACTION', subcategory: 'DRIVE' },
      ],
    });
    await type('Where are the drive blocks?');
    const refs = container.querySelectorAll<HTMLElement>('.edu-chat-category-ref');
    expect([...refs].map((r) => r.textContent)).toEqual(['Action', 'Drive']);
    expect([...refs].map((r) => r.tagName)).toEqual(['SPAN', 'SPAN']);
    expect(refs[0]?.style.getPropertyValue('--edu-category-colour')).toBe(
      STANDARD_CATEGORY_COLORS.ACTION,
    );
    expect(refs[0]?.querySelector('svg')).not.toBeNull();
    // A subcategory names its category on hover.
    expect(refs[1]?.getAttribute('title')).toBe('Action > Drive');
  });

  it('switches the toolbox tier from a tier button in an answer', async () => {
    await onboard();
    useLabStore.getState().setTier('beginner');
    answers.push({
      kind: 'answer',
      answerId: ANSWER_ID,
      raw: 'Switch to [[ui:tier_expert]]',
      droppedSnippet: false,
      segments: [
        { kind: 'text', text: 'Switch to ' },
        { kind: 'ui', id: 'tier_expert' },
      ],
    });
    await type('Where is the block?');
    expect(requests[0]?.tier).toBe('beginner');
    const tierButton = container.querySelector<HTMLButtonElement>('button.edu-chat-ui-ref');
    expect(tierButton?.textContent).toBe('Advanced');
    if (tierButton) await click(tierButton);
    expect(useLabStore.getState().tier).toBe('expert');
  });

  it('warns about personal data before sending it', async () => {
    await onboard();
    await type('my mail is anna@example.org');
    expect(requests).toHaveLength(0);
    expect(container.textContent).toContain('This looks like personal information.');
    await click(button('Send anyway'));
    expect(requests).toHaveLength(1);
  });

  it('starts a new chat on a robot switch and drops the answer still on its way', async () => {
    await onboard();
    answers.push({
      kind: 'answer',
      answerId: ANSWER_ID,
      raw: 'Hi',
      droppedSnippet: false,
      segments: [],
    });
    await type('Hello');
    expect(useLabStore.getState().chatEntries).toHaveLength(2);

    let resolveAnswer: (response: Response) => void = () => undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>((resolve) => (resolveAnswer = resolve))),
    );
    await type('And now?');
    expect(useLabStore.getState().chatPending).toBe(true);
    act(() => useLabStore.getState().setRobotPlatform('calliopev3'));
    const late: ChatResponse = {
      kind: 'answer',
      answerId: ANSWER_ID,
      raw: 'Late',
      droppedSnippet: false,
      segments: [],
    };
    await act(async () => {
      resolveAnswer(new Response(JSON.stringify(late), { status: 200 }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(useLabStore.getState().chatEntries).toEqual([]);
    expect(useLabStore.getState().chatPending).toBe(false);
  });

  it('cuts long answers off in the history, so later requests stay valid', async () => {
    await onboard();
    answers.push({
      kind: 'answer',
      answerId: ANSWER_ID,
      raw: 'x'.repeat(5000),
      droppedSnippet: false,
      segments: [],
    });
    await type('Tell me everything');
    await type('Thanks');
    expect(requests).toHaveLength(2);
    expect(requests[1]?.history[1]?.text).toHaveLength(CHAT_TURN_MAX_LENGTH);
  });

  it('lets the user change their avatar by clicking the header icon', async () => {
    await onboard();
    answers.push({
      kind: 'answer',
      answerId: ANSWER_ID,
      raw: 'Hi',
      droppedSnippet: false,
      segments: [],
    });
    await type('Hello');
    expect(container.querySelector('.edu-chat-row-user .edu-chat-avatar')?.textContent).toBe('🐶');

    const changeBtn = container.querySelector<HTMLButtonElement>('.edu-chat-avatar-btn');
    if (!changeBtn) throw new Error('No avatar button');
    await click(changeBtn);
    expect(container.textContent).toContain('Pick your avatar');
    await click(button('🦄'));

    expect(container.querySelector('.edu-chat-row-user .edu-chat-avatar')?.textContent).toBe('🦄');
    expect(container.textContent).toContain('Hello');
    expect(sessionStorage.getItem('edu-chat-avatar')).toBe('🦄');
  });
});
