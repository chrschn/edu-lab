import { loadLocale } from '@edulab/i18n';
import { describe, expect, it } from 'vitest';
import {
  clampWindowPosition,
  FLOATING_WINDOW_MARGIN_PX as M,
} from '../simulation/floating_window.js';
import { formatSimValue } from '../simulation/sim_values_panel.js';
import { useLabStore } from '../store/use_lab_store.js';

describe('formatSimValue', () => {
  it('rounds numbers for their unit and appends it', () => {
    expect(formatSimValue(12.345, 'cm', 'en')).toBe('12.3 cm');
    expect(formatSimValue(42.6, '%', 'en')).toBe('43 %');
    expect(formatSimValue(1.25, 's', 'en')).toBe('1.3 s');
    expect(formatSimValue(1 / 3, undefined, 'en')).toBe('0.333');
    expect(formatSimValue(5, undefined, 'en')).toBe('5');
  });

  it('translates booleans and formats lists element by element', async () => {
    await loadLocale('de');
    expect(formatSimValue(true, undefined, 'en')).toBe('true');
    expect(formatSimValue(false, undefined, 'de')).toBe('falsch');
    expect(formatSimValue([255, 0.5, 3], undefined, 'en')).toBe('[255, 0.5, 3]');
  });

  it('shows colors as their hex value and missing values as a dash', () => {
    expect(formatSimValue('#ff0000', 'colour', 'en')).toBe('#ff0000');
    expect(formatSimValue(null, undefined, 'en')).toBe('–');
  });
});

describe('clampWindowPosition', () => {
  const size = { width: 240, height: 300 };
  const bounds = { width: 1000, height: 600 };

  it('keeps a position at which the window lies inside the area', () => {
    expect(clampWindowPosition({ x: 100, y: 50 }, size, bounds)).toEqual({ x: 100, y: 50 });
  });

  it('moves the window back inside the area, keeping a margin to its edges', () => {
    expect(clampWindowPosition({ x: -50, y: -10 }, size, bounds)).toEqual({ x: M, y: M });
    expect(clampWindowPosition({ x: 900, y: 500 }, size, bounds)).toEqual({
      x: 1000 - 240 - M,
      y: 600 - 300 - M,
    });
  });

  it('puts a window taller than the area at its top', () => {
    expect(clampWindowPosition({ x: 100, y: 200 }, { width: 240, height: 800 }, bounds)).toEqual({
      x: 100,
      y: M,
    });
  });
});

describe('raiseFloatingWindow', () => {
  it('moves a window to the front of the others', () => {
    const { raiseFloatingWindow } = useLabStore.getState();
    raiseFloatingWindow('simValuesPanel');
    raiseFloatingWindow('simRobotView');
    expect(useLabStore.getState().floatingWindowOrder).toEqual(['simValuesPanel', 'simRobotView']);
    raiseFloatingWindow('simValuesPanel');
    expect(useLabStore.getState().floatingWindowOrder).toEqual(['simRobotView', 'simValuesPanel']);
  });
});
