/** Mounts the {@link App} or a standalone page once its initial language is loaded. */
// Must run before any store module loads, as the store picks the initial robot on load.
import './platform_config_init.js';
import { loadLocale } from '@edulab/i18n';
import { normalizeClassCode } from '@edulab/protocol';
import { StrictMode } from 'react';
import type { ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { initCloudPrograms, refreshSession } from './api/cloud_programs.js';
import { loadFeaturesConfig, setFeaturesConfig } from './features_config.js';
import { initRobotLink } from './hardware/robot_link.js';
import { initLeaveGuard } from './leave_guard.js';
import { loadSharedProgramFromUrl } from './share/share_link.js';
import { useLabStore } from './store/use_lab_store.js';

function mount(page: ReactElement): void {
  const container = document.getElementById('root');
  if (!container) return;
  createRoot(container).render(<StrictMode>{page}</StrictMode>);
}

/** The page a path outside the lab shows, e.g. from a link in a mail; null for the lab. */
async function standalonePage(): Promise<ReactElement | null> {
  const { pathname, search } = window.location;
  const token = new URLSearchParams(search).get('token') ?? '';
  if (
    pathname !== '/privacy' &&
    pathname !== '/imprint' &&
    pathname !== '/verify' &&
    pathname !== '/reset'
  ) {
    return null;
  }
  const { ImprintPage, PrivacyPage, ResetPage, VerifyPage } = await import(
    './account/standalone_pages.js'
  );
  if (pathname === '/privacy') return <PrivacyPage />;
  if (pathname === '/imprint') return <ImprintPage />;
  if (pathname === '/verify') {
    if (search) window.history.replaceState(window.history.state, '', pathname);
    return <VerifyPage token={token} />;
  }
  if (search) window.history.replaceState(window.history.state, '', pathname);
  return <ResetPage token={token} />;
}

/** A card's QR code opens `/join/<class code>`: the lab, with the group's login. */
function openJoinLink(): void {
  const match = /^\/join\/([^/]+)\/?$/.exec(window.location.pathname);
  if (!match?.[1]) return;
  window.history.replaceState(window.history.state, '', '/');
  let decoded: string;
  try {
    decoded = decodeURIComponent(match[1]);
  } catch {
    return;
  }
  const classCode = normalizeClassCode(decoded);
  if (!classCode) return;
  useLabStore.setState({ accountDialog: 'login', loginClassCode: classCode });
}

export async function startApp(): Promise<void> {
  try {
    await loadLocale(useLabStore.getState().locale);
  } catch (error: unknown) {
    console.error(error);
    // English is bundled.
    useLabStore.setState({ locale: 'en' });
  }
  const page = await standalonePage();
  if (page) {
    mount(page);
    return;
  }
  openJoinLink();
  setFeaturesConfig(await loadFeaturesConfig());
  await loadSharedProgramFromUrl();
  initRobotLink();
  initLeaveGuard();
  initCloudPrograms();
  void refreshSession();
  const { App } = await import('./app.js');
  mount(<App />);
}
