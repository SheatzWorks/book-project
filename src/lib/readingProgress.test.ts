import { describe, it, expect, beforeEach } from 'vitest';
import { loadReadingPosition, saveReadingPosition } from '@/lib/readingProgress';

beforeEach(() => {
  const store = new Map<string, string>();
  // @ts-expect-error test stub
  globalThis.localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  };
  // @ts-expect-error test stub
  globalThis.window = { localStorage: globalThis.localStorage };
});

describe('readingProgress', () => {
  it('round-trips a position', () => {
    saveReadingPosition('pg-1342', 42);
    expect(loadReadingPosition('pg-1342')).toBe(42);
  });

  it('page 0 clears the entry', () => {
    saveReadingPosition('pg-1342', 42);
    saveReadingPosition('pg-1342', 0);
    expect(loadReadingPosition('pg-1342')).toBe(0);
  });
});