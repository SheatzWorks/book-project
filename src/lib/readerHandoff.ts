'use client';

import type { BookItem } from '@/types/book';

/**
 * Hands the full BookItem to the standalone reader page.
 *
 * The storefront knows the complete volume (cover, colors, Gutenberg id) but
 * a URL can only carry the id — and volumes pulled from Open Library search
 * cannot be re-resolved server-side from their id alone. Before navigating to
 * /read/[id] the opener stages the book in sessionStorage; the reader prefers
 * resolveBook() and falls back to this snapshot when the id is not resolvable.
 */
const HANDOFF_KEY = 'bibliotheca_reader_handoff';

export function stageReaderHandoff(book: BookItem): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(HANDOFF_KEY, JSON.stringify(book));
  } catch {
    // Private browsing or a full quota — resolveBook() still handles the
    // curated and Gutenberg ids, so navigation stays useful.
  }
}

export function readReaderHandoff(id: string): BookItem | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(HANDOFF_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BookItem;
    if (
      parsed &&
      typeof parsed.title === 'string' &&
      (parsed.id === id || readerIdFor(parsed) === id)
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

/** The URL id a volume is opened under in the standalone reader. */
export function readerIdFor(book: BookItem): string {
  return book.gutenbergId ? `pg-${book.gutenbergId}` : book.id;
}
