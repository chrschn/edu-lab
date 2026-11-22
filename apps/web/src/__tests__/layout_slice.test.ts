import { describe, expect, it } from 'vitest';
import { tierFromUrlQuery } from '../store/layout_slice.js';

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
