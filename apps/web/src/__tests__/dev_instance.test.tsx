// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrivacyPage } from '../account/standalone_pages.js';
import { TopNavbar } from '../components/top_navbar.js';
import { useLabStore } from '../store/use_lab_store.js';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  useLabStore.setState({
    locale: 'en',
    chatDebug: false,
    productionUrl: 'https://lab.example.org',
    showLanding: true,
    section: 'lab',
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify({ rc: 'ok', user: null }), { status: 200 })),
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('dev test-instance UI', () => {
  it('hides the top-bar warning badge when chatDebug is off', () => {
    act(() => root.render(<TopNavbar />));
    expect(container.querySelector('.edu-dev-badge')).toBeNull();
  });

  it('shows a centered warning badge that opens an info modal with prod and privacy links', () => {
    useLabStore.setState({ chatDebug: true, productionUrl: 'https://prod.example.org' });
    act(() => root.render(<TopNavbar />));
    const badge = container.querySelector<HTMLButtonElement>('.edu-dev-badge');
    expect(badge?.textContent).toContain('Test instance');
    if (!badge) throw new Error('No dev badge');
    act(() => badge.click());
    expect(container.textContent).toContain('Development & Test Instance');
    expect(
      container.querySelector<HTMLAnchorElement>(
        '.edu-dev-modal-links a[href="https://prod.example.org"]',
      ),
    ).not.toBeNull();
    expect(
      container.querySelector<HTMLAnchorElement>('.edu-dev-modal-links a[href="/privacy"]'),
    ).not.toBeNull();
  });

  it('renders the privacy addendum only when chatDebug is enabled', async () => {
    await act(async () => {
      root.render(<PrivacyPage />);
      await Promise.resolve();
    });
    expect(container.querySelector('.edu-legal-dev-notice')).toBeNull();

    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              rc: 'ok',
              user: null,
              chatDebug: true,
              productionUrl: 'https://prod.example.org',
            }),
            { status: 200 },
          ),
        ),
      ),
    );
    act(() => root.unmount());
    root = createRoot(container);
    await act(async () => {
      root.render(<PrivacyPage />);
      await Promise.resolve();
    });
    const notice = container.querySelector('.edu-legal-dev-notice');
    expect(notice?.textContent).toContain('Besonderer Hinweis für diese Testinstanz');
    expect(notice?.textContent).toContain('https://prod.example.org');
  });
});
