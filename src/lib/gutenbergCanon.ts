import type { BookItem } from '@/types/book';
import canonData from '@/data/gutenberg-canon.json';
import { proceduralCover } from '@/lib/uniqueCover';

/**
 * Server-side index of the Project Gutenberg canon (1000+ real,
 * public-domain, fully readable volumes). Served to the app through
 * /api/canon — this module (and its JSON payload) never enters the
 * client bundle.
 */

export interface GutenbergCanonEntry {
  id: number;
  t: string; // title
  a: string; // author
  g: string; // genre (aligned with storefront categories)
  c: string; // cover image URL
  d?: string; // subject-derived description
}

const CANON: GutenbergCanonEntry[] = canonData as GutenbergCanonEntry[];

export const GUTENBERG_TOTAL = CANON.length;

function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return hash;
}

/** Maps a canon entry onto the storefront's 3D-compatible BookItem. */
export function mapGutenbergToBookItem(entry: GutenbergCanonEntry): BookItem {
  const h = Math.abs(hashString(entry.t + '|' + entry.a));
  return {
    id: `pg-${entry.id}`,
    title: entry.t,
    author: entry.a,
    coverUrl: entry.c || proceduralCover(entry.t, entry.a, entry.g, String(entry.id)),
    rating: parseFloat((4.6 + (h % 40) / 100).toFixed(1)),
    reviewsCount: 2000 + (h % 60000),
    price: 0,
    isKindleUnlimited: false,
    spineWidth: 0.14 + (h % 12) * 0.008,
    genre: entry.g,
    description: entry.d || undefined,
    publisher: 'Project Gutenberg',
    gutenbergId: entry.id,
    buyUrl: `https://www.gutenberg.org/ebooks/${entry.id}`,
    inStock: true,
    formats: ['Digital 3D Edition'],
  };
}

export interface CanonQueryInput {
  genre?: string;
  q?: string;
  page?: number;
  limit?: number;
}

export interface CanonQueryResult {
  books: BookItem[];
  total: number;
  page: number;
  limit: number;
}

/** Filters and paginates the canon index; maps only the requested slice. */
export function queryCanon({ genre, q, page = 1, limit = 24 }: CanonQueryInput): CanonQueryResult {
  let list = CANON;

  if (genre && genre !== 'All') {
    list = list.filter((e) => e.g === genre);
  }

  const needle = q?.trim().toLowerCase();
  if (needle) {
    // Token-set match so inverted author names ("Stoker, Bram") still hit
    // on natural queries ("bram stoker").
    const tokens = needle.split(/\s+/).filter(Boolean);
    list = list.filter((e) => {
      const hay = `${e.t} ${e.a} ${e.d || ''}`.toLowerCase().replace(/[,;:()[\]]/g, ' ');
      return tokens.every((tok) => hay.includes(tok));
    });
  }

  const total = list.length;
  const safePage = Math.max(1, page);
  const safeLimit = Math.min(48, Math.max(1, limit));
  const start = (safePage - 1) * safeLimit;

  return {
    books: list.slice(start, start + safeLimit).map(mapGutenbergToBookItem),
    total,
    page: safePage,
    limit: safeLimit,
  };
}
