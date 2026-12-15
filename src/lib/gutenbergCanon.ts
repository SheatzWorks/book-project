import type { BookItem } from '@/types/book';
import canonData from '@/data/gutenberg-canon.json';
import { proceduralCover, hashString } from '@/lib/uniqueCover';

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

// ── Title + author matching against the canon ──────────────────────────────
// Normalized lookup index, built lazily once per server process so repeated
// /api/books requests don't re-normalize 1,600+ titles every call.

const norm = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// Canon authors are stored inverted ("Last, First"); external sources may use
// either form. The comma check must run on the RAW string.
export function authorSurname(author: string): string {
  const raw = author.includes(',') ? author.split(',')[0] : author.split(' ').pop() || '';
  return norm(raw);
}

interface CanonMatchIndexEntry {
  entry: GutenbergCanonEntry;
  t: string;
  s: string;
}

let matchIndex: CanonMatchIndexEntry[] | null = null;

function getMatchIndex(): CanonMatchIndexEntry[] {
  if (!matchIndex) {
    matchIndex = CANON.map((entry) => ({ entry, t: norm(entry.t), s: authorSurname(entry.a) }));
  }
  return matchIndex;
}

/**
 * Finds the canon entry for an external (e.g. Open Library) book so it can be
 * upgraded to the full public-domain text. Requires the author surname to
 * match (allowing initials, compound surnames and inverted order) and the
 * normalized titles to overlap, so modern retellings ("Pride and Prejudice and
 * Zombies") never hijack a classic's identity. Books first published after
 * 1932 are skipped outright — they cannot be the same work as a Project
 * Gutenberg text.
 */
export function findCanonMatch(
  title: string,
  author: string,
  publishedYear?: number
): GutenbergCanonEntry | null {
  if (publishedYear && publishedYear > 1932) return null;

  const ct = norm(title);
  if (!ct) return null;
  const cs = authorSurname(author);
  if (!cs) return null;

  // Significant title words (drop 1-2 char glue like "of", "a", "an"; keep
  // numerals such as "1844") used for overlap scoring when the plain
  // substring rules are too strict for subtitle-laden external titles.
  const titleTokens = ct.split(' ').filter((t) => t.length > 2 || /^\d+$/.test(t));
  const firstToken = titleTokens[0] ?? '';

  let bestEntry: GutenbergCanonEntry | null = null;
  let bestScore = 0;
  const consider = (entry: GutenbergCanonEntry, score: number) => {
    if (score > bestScore) {
      bestScore = score;
      bestEntry = entry;
    }
  };

  for (const idx of getMatchIndex()) {
    // Author gate. Exact surname is the normal path; containment covers
    // initials ("L. M. Montgomery"), compound surnames and name forms the
    // simple surname extractor cannot invert.
    const authorOk =
      idx.s === cs ||
      (cs.length >= 4 && (idx.s.startsWith(cs) || cs.startsWith(idx.s))) ||
      idx.entry.a.toLowerCase().includes(cs);
    if (!authorOk) continue;

    let score = 0;
    if (idx.t === ct) score = 3;
    else if (idx.t.startsWith(`${ct} `) || ct.startsWith(`${idx.t} `)) score = 2;
    else if (idx.t.includes(ct) || ct.includes(idx.t)) score = 1;

    if (score === 0 && titleTokens.length > 0) {
      // Token-overlap scoring: "Jane Eyre: An Autobiography" still resolves
      // to "Jane Eyre". Requiring the first significant token to match keeps
      // same-author lookalikes ("Adventures of…" vs "Return of…") apart.
      const canonTokens = new Set(idx.t.split(' '));
      const hits = titleTokens.filter((t) => canonTokens.has(t)).length;
      if (hits >= 2 && canonTokens.has(firstToken)) {
        const ratio = hits / Math.max(1, Math.min(titleTokens.length, canonTokens.size));
        if (ratio >= 0.6) score = 1 + ratio * 0.5;
      }
    }

    if (score > 0) consider(idx.entry, score);
  }
  return bestEntry;
}

/** Maps a canon entry onto the storefront's 3D-compatible BookItem. */
/** One canon entry by Project Gutenberg id (used by deep links and the API). */
export function canonBookById(gutenbergId: number): BookItem | null {
  const entry = CANON.find((e) => e.id === gutenbergId);
  return entry ? mapGutenbergToBookItem(entry) : null;
}

export function mapGutenbergToBookItem(entry: GutenbergCanonEntry): BookItem {
  const h = Math.abs(hashString(entry.t + '|' + entry.a));
  return {
    id: `pg-${entry.id}`,
    title: entry.t,
    author: entry.a,
    coverUrl: entry.c ? `/api/cover?id=${entry.id}` : proceduralCover(entry.t, entry.a, entry.g, String(entry.id)),
    rating: 0,
    reviewsCount: 0,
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
