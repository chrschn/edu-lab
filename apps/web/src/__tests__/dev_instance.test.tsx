// @vitest-environment jsdom
import { loadLocale } from '@edulab/i18n';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ImprintPage, PrivacyPage } from '../account/standalone_pages.js';
import { TopNavbar } from '../components/top_navbar.js';
import { useLabStore } from '../store/use_lab_store.js';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

/** Flushes pending `fetch` / `Response.text()` / `loadLocale` promises in React effects. */
async function flushAsyncEffects(): Promise<void> {
  await loadLocale('de');
  await new Promise((resolve) => setTimeout(resolve, 0));
}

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
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string | URL | Request) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('privacy.md')) {
          return Promise.resolve(
            new Response('# Datenschutzerklärung\n\nBeispieltext.', {
              status: 200,
              headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
            }),
          );
        }
        return Promise.resolve(
          new Response(JSON.stringify({ rc: 'ok', user: null }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }),
    );
    await act(async () => {
      root.render(<PrivacyPage />);
      await flushAsyncEffects();
    });
    expect(container.querySelector('.edu-legal-dev-notice')).toBeNull();
    expect(container.textContent).toContain('Beispieltext.');

    vi.stubGlobal(
      'fetch',
      vi.fn((input: string | URL | Request) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('privacy.md')) {
          return Promise.resolve(
            new Response('# Datenschutzerklärung\n\nBeispieltext.', {
              status: 200,
              headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
            }),
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              rc: 'ok',
              user: null,
              chatDebug: true,
              productionUrl: 'https://prod.example.org',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }),
    );
    act(() => root.unmount());
    root = createRoot(container);
    await act(async () => {
      root.render(<PrivacyPage />);
      await flushAsyncEffects();
    });
    const notice = container.querySelector('.edu-legal-dev-notice');
    expect(notice?.textContent).toContain('Besonderer Hinweis für diese Testinstanz');
    expect(notice?.textContent).toContain('https://prod.example.org');
  });

  it('shows a placeholder on /privacy and /imprint when no markdown file is mounted', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string | URL | Request) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('.md')) {
          return Promise.resolve(new Response('Not found', { status: 404 }));
        }
        return Promise.resolve(
          new Response(JSON.stringify({ rc: 'ok', user: null }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }),
    );
    await act(async () => {
      root.render(<ImprintPage />);
      await flushAsyncEffects();
    });
    expect(container.textContent).toContain('Imprint');
    expect(container.textContent).toContain('To be completed by the operator of this site.');
  });
});
