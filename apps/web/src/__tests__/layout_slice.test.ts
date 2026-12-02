import { describe, expect, it } from 'vitest';
import { tierFromUrlQuery } from '../store/layout_slice.js';
import { useLabStore } from '../store/use_lab_store.js';

describe('tier URL parameter', () => {
  it('selects the beginner or expert tier', () => {
    expect(tierFromUrlQuery('?tier=beginner')).toBe('beginner');
    expect(tierFromUrlQuery('?loadSystem=ev3dev&tier=Expert')).toBe('expert');
  });

  it('falls back to the beginner tier without a known value', () => {
    expect(tierFromUrlQuery('')).toBe('beginner');
    expect(tierFromUrlQuery('?tier=advanced')).toBe('beginner');
    expect(tierFromUrlQuery('?tier=toString')).toBe('beginner');
  });
});

describe('landing page from the lab', () => {
  it('opens over the lab and stops the simulation', () => {
    useLabStore.setState({ showLanding: false, simRunning: true });
    useLabStore.getState().openLanding();
    const { showLanding, simRunning } = useLabStore.getState();
    expect({ showLanding, simRunning }).toEqual({ showLanding: true, simRunning: false });
  });
});

describe('lab changes', () => {
  it('are noted by user edits and cleared by a robot change', () => {
    useLabStore.getState().setRobotPlatform('mbot');
    expect(useLabStore.getState().labChanged).toBe(false);
    useLabStore.getState().selectPresetConfiguration('standard');
    expect(useLabStore.getState().labChanged).toBe(true);
    useLabStore.getState().setRobotPlatform('mbot');
    useLabStore.getState().setNativeCodeOverride('// edited');
    expect(useLabStore.getState().labChanged).toBe(true);
    useLabStore.getState().setRobotPlatform('mbot');
    useLabStore.getState().markLabChanged();
    expect(useLabStore.getState().labChanged).toBe(true);
  });

  it('are cleared by saving', () => {
    useLabStore.getState().markLabChanged();
    useLabStore.getState().markLabUnchanged();
    expect(useLabStore.getState().labChanged).toBe(false);
  });
});
