/** Warns before the page unloads while the lab has unsaved changes. */
import { useLabStore } from './store/use_lab_store.js';

/** Asks the browser to confirm reloads, closing the tab, and navigating to another page. */
export function initLeaveGuard(): void {
  window.addEventListener('beforeunload', (event) => {
    const { labChanged, showLanding } = useLabStore.getState();
    // Opening the start page from a changed lab was already confirmed.
    if (labChanged && !showLanding) event.preventDefault();
  });
}
