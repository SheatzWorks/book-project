/**
 * Per-volume summaries, kept in localStorage so a book is summarized once.
 *
 * The text is a few hundred bytes, so a plain JSON map is plenty; the oldest
 * entries are dropped when the map grows past a sensible cap. Every operation
 * degrades to a no-op when storage is unavailable.
 */
import type { SummarySource } from './summaryPrompt';

export interface CachedSummary {
  text: string;
  createdAt: number;
  source: SummarySource;
}

// v2: summaries written by the previous extractor are not regenerated
// automatically, so the key was bumped when the summarizer model changed.
const STORAGE_KEY = 'bibliotheca:ai-summaries:v2';
const MAX_ENTRIES = 150;

type SummaryMap = Record<string, CachedSummary>;

function storage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readAll(): SummaryMap {
  const store = storage();
  if (!store) return {};
  try {
    const raw = store.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as SummaryMap;
  } catch {
    return {};
  }
}

function writeAll(map: SummaryMap): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Quota exceeded / private mode — the summary is still shown this session.
  }
}

export function readSummary(bookId: string): CachedSummary | null {
  const entry = readAll()[bookId];
  if (!entry || typeof entry.text !== 'string' || entry.text.length === 0) {
    return null;
  }
  return entry;
}

export function writeSummary(
  bookId: string,
  text: string,
  source: SummarySource
): void {
  const trimmed = text.trim();
  if (!trimmed) return;

  const map = readAll();
  map[bookId] = { text: trimmed, createdAt: Date.now(), source };

  const ids = Object.keys(map);
  if (ids.length > MAX_ENTRIES) {
    ids
      .sort((a, b) => (map[a]?.createdAt ?? 0) - (map[b]?.createdAt ?? 0))
      .slice(0, ids.length - MAX_ENTRIES)
      .forEach((id) => delete map[id]);
  }

  writeAll(map);
}

export function clearSummaries(): void {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to do.
  }
}
