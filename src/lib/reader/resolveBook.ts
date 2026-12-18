import type { BookItem } from '@/types/book';
import { REAL_CURATED_BOOKS } from '@/data/featuredBooks';

/**
 * Resolves a reader route id to a BookItem without pulling the server-only
 * Gutenberg canon index into the client bundle.
 */
export async function resolveBook(id: string): Promise<BookItem | null> {
  const curated = REAL_CURATED_BOOKS.find((b) => b.id === id);
  if (curated) return curated;

  const pgMatch = /^pg-(\d+)$/.exec(id);
  if (pgMatch) {
    const n = Number(pgMatch[1]);
    if (!Number.isInteger(n) || n <= 0) return null;

    // Prefer the richer curated record when a curated classic shares this id.
    const curatedByPg = REAL_CURATED_BOOKS.find((b) => b.gutenbergId === n);
    if (curatedByPg) return curatedByPg;

    try {
      const res = await fetch(`/api/canon?id=${n}`);
      if (!res.ok) return null;
      const data = (await res.json()) as { books?: BookItem[] };
      return data.books?.[0] ?? null;
    } catch {
      return null;
    }
  }
  return null;
}
