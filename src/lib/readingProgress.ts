'use client';

/**
 * Per-volume reading position, persisted in localStorage so reopening a book
 * returns to the page the reader stopped on instead of page 1.
 */

const STORAGE_KEY = 'bibliotheca_reading_positions';
// A reader rarely revisits hundreds of volumes; cap the map so storage can't
// grow without bound.
const MAX_ENTRIES = 200;

type Positions = Record<string, number>;

function readAll(): Positions {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const positions: Positions = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        positions[id] = Math.floor(value);
      }
    }
    return positions;
  } catch {
    return {};
  }
}

/** Page cursor the reader last stopped on for this volume (0 = never opened). */
export function loadReadingPosition(bookId: string): number {
  return readAll()[bookId] ?? 0;
}

/** Records the current page cursor; page 1 clears the entry. */
export function saveReadingPosition(bookId: string, pageIndex: number): void {
  if (typeof window === 'undefined' || !Number.isFinite(pageIndex)) return;
  try {
    const all = readAll();
    if (pageIndex > 0) {
      all[bookId] = Math.floor(pageIndex);
    } else {
      delete all[bookId];
    }
    const ids = Object.keys(all);
    if (ids.length > MAX_ENTRIES) {
      for (const stale of ids.slice(0, ids.length - MAX_ENTRIES)) {
        delete all[stale];
      }
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Private browsing or a full quota: progress is a convenience, never fatal.
  }
}
