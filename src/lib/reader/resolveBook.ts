import type { BookItem } from '@/types/book';
import { REAL_CURATED_BOOKS } from '@/data/featuredBooks';
import { queryCanon, mapGutenbergToBookItem } from '@/lib/gutenbergCanon';

export async function resolveBook(id: string): Promise<BookItem | null> {
  const curated = REAL_CURATED_BOOKS.find((b) => b.id === id);
  if (curated) return curated;
  if (id.startsWith('pg-')) {
    const n = Number(id.slice(3));
    const res = queryCanon({ q: '', page: 1, limit: 2000 });
    const entry = (res as any).entries?.find((e: any) => e.id === n);
    if (entry) return mapGutenbergToBookItem(entry);
  }
  return null;
}
