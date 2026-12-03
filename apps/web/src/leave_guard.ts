/** Warns before the page unloads while the lab has changes that aren't saved in the cloud. */
import { useLabStore } from './store/use_lab_store.js';

/** Asks the browser to confirm reloads, closing the tab, and navigating to another page. */
export function initLeaveGuard(): void {
  window.addEventListener('beforeunload', (event) => {
    const { labChanged, showLanding, cloudProgram, saveStatus } = useLabStore.getState();
    // A program saved in the cloud is safe; opening the start page from a changed lab was
    // already confirmed.
    if (cloudProgram && saveStatus === 'saved') return;
    if (labChanged && !showLanding) event.preventDefault();
  });
}
