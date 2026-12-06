// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetGroup, recentGroups, rememberGroup } from '../account/recent_groups.js';

/** An in-memory `Storage`: Node's own `localStorage` shadows jsdom's and is undefined here. */
class MemoryStorage implements Storage {
  private readonly items = new Map<string, string>();
  get length(): number {
    return this.items.size;
  }
  clear(): void {
    this.items.clear();
  }
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  key(index: number): string | null {
    return [...this.items.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.items.delete(key);
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

describe('recent groups', () => {
  beforeEach(() => vi.stubGlobal('localStorage', new MemoryStorage()));
  afterEach(() => vi.unstubAllGlobals());

  it('keeps the five most recent codes, newest first and without repeats', () => {
    for (const code of ['AAA111', 'BBB222', 'CCC333', 'DDD444', 'EEE555', 'FFF666']) {
      rememberGroup(code);
    }
    expect(rememberGroup('ccc-333')).toEqual(['CCC333', 'FFF666', 'EEE555', 'DDD444', 'BBB222']);
    expect(recentGroups()).toEqual(['CCC333', 'FFF666', 'EEE555', 'DDD444', 'BBB222']);
  });

  it('forgets a code, and clears the key with the last one', () => {
    rememberGroup('AAA111');
    rememberGroup('BBB222');
    expect(forgetGroup('AAA111')).toEqual(['BBB222']);
    expect(forgetGroup('BBB222')).toEqual([]);
    expect(window.localStorage.getItem('edu-recent-groups')).toBeNull();
  });

  it('ignores stored values that are not class codes', () => {
    window.localStorage.setItem('edu-recent-groups', JSON.stringify(['AAA111', 42, 'nope']));
    expect(recentGroups()).toEqual(['AAA111']);
    window.localStorage.setItem('edu-recent-groups', '{broken');
    expect(recentGroups()).toEqual([]);
  });
});
