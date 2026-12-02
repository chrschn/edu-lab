/** Mounts the {@link App} once its initial language is loaded. */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app.js';
import { fetchChatAvailable } from './chat/chat_api.js';
import { loadLabLocale } from './blockly/blockly_locale.js';
import { initRobotLink } from './hardware/robot_link.js';
import { initLeaveGuard } from './leave_guard.js';
import { loadSharedProgramFromUrl } from './share/share_link.js';
import { useLabStore } from './store/use_lab_store.js';

function mount(): void {
  const container = document.getElementById('root');
  if (!container) return;
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

export async function startApp(): Promise<void> {
  try {
    await loadLabLocale(useLabStore.getState().locale);
  } catch (error: unknown) {
    console.error(error);
    // English is bundled.
    useLabStore.setState({ locale: 'en' });
  }
  await loadSharedProgramFromUrl();
  initRobotLink();
  initLeaveGuard();
  // The chat drawer appears once the server says it offers the chat.
  void fetchChatAvailable().then((available) => useLabStore.getState().setChatAvailable(available));
  mount();
}
