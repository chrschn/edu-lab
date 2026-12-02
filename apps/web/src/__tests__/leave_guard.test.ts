// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest';
import { initLeaveGuard } from '../leave_guard.js';
import { useLabStore } from '../store/use_lab_store.js';

/** Whether leaving the page now asks the user first. */
function leavingAsks(): boolean {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe('leaving the page', () => {
  beforeAll(() => initLeaveGuard());

  it('asks first while the lab has unsaved changes', () => {
    useLabStore.setState({ showLanding: false, labChanged: false });
    expect(leavingAsks()).toBe(false);
    useLabStore.getState().markLabChanged();
    expect(leavingAsks()).toBe(true);
    useLabStore.getState().markLabUnchanged();
    expect(leavingAsks()).toBe(false);
  });

  it('does not ask from the start page', () => {
    useLabStore.setState({ showLanding: true, labChanged: true });
    expect(leavingAsks()).toBe(false);
  });
});
