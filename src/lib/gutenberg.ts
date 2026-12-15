import type { BookItem } from '@/types/book';
import type { PageContent } from '@/components/books/textures';
import { readCachedText, writeCachedText } from '@/lib/textStore';

/**
 * Project Gutenberg helpers.
 *
 * This module is deliberately JSON-free so it can be imported from API
 * routes (server) and from client components/hooks alike without pulling
 * the canon catalog into the browser bundle. The catalog index itself
 * lives in `gutenbergCanon.ts` (server-only).
 */

export interface CanonQuery {
  genre?: string;
  q?: string;
  page?: number;
  limit?: number;
}

export interface CanonResult {
  books: BookItem[];
  total: number;
  page: number;
  limit: number;
}

/**
 * Removes the Project Gutenberg license header/footer boilerplate, keeping
 * only the book itself. Older files use "PROJECT GUTENBERG TEXT" instead of
 * "…EBOOK"; both spellings are handled.
 */
export function stripGutenbergBoilerplate(raw: string): string {
  const startMatch = raw.match(/\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG (?:EBOOK|TEXT)[^\n]*\*\*\*/i);
  const endMatch = raw.match(/\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG (?:EBOOK|TEXT)[^\n]*\*\*\*/i);

  let startAt = 0;
  let endAt = raw.length;
  if (startMatch && startMatch.index !== undefined) {
    startAt = startMatch.index + startMatch[0].length;
  }
  if (endMatch && endMatch.index !== undefined && endMatch.index > startAt) {
    endAt = endMatch.index;
  }

  return raw
    .slice(startAt, endAt)
    .replace(/\f/g, '\n\n') // page-break form feeds in plain text
    .trim();
}

const CHAPTER_HEADING =
  /^(?:chapter|part|book|section|canto|act|scene|letter|preface|introduction|conclusion|epilogue|prologue|foreword|afterword|appendix)\b\s*(?:[ivxlcdm]+|\d{1,3}|[a-z]{2,9})?[\s.]*$/i;
const CHAPTER_TITLED_HEADING =
  /^(?:chapter|part|book|section|canto|act|scene|letter)\s+(?:[ivxlcdm]+|\d{1,3})[.:\u2014\u2022-]\s*\S.{0,60}$/i;
const ALL_CAPS_HEADING = /^[A-Z][A-Z\s.'"':;,\-]{2,70}$/;

/**
 * Splits a full plain-text book into book-like reading pages, with
 * chapter/section headings promoted to the page's running head.
 */
// Line-budget pagination. The open-book page texture renders its type at a
// nominal 64px Georgia on a ~1,270px measure — about 34 characters per line
// once the first-line indent and the chapter-opening drop cap column are
// accounted for — and the printable area between header and footer holds 16
// such lines at the 1.48 line ratio. Packing pages on this same line budget
// means (a) the texture's shrink-to-fit safety pass almost never engages and
// no line is ever dropped, and (b) page counts are real: a long volume
// paginates into thousands of pages instead of an arbitrary handful.
const PAGINATION_CHARS_PER_LINE = 34;
const PAGINATION_LINES_PER_PAGE = 16;

export function paginateBookText(text: string): PageContent[] {
  if (!text || !text.trim()) return [];

  const normalized = text
    .replace(/\r\n/g, '\n')
    .replace(/\f/g, '\n\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const paragraphs = normalized
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean);
  if (paragraphs.length === 0) return [];

  const pages: PageContent[] = [];
  let chapterHeading: string | undefined;
  // The first page pushed after a heading is the chapter opening (drop cap).
  let chapterStartPending = false;
  let buffer: string[] = [];
  let bufferLines = 0;

  const flush = () => {
    if (buffer.length === 0) return;
    pages.push({
      chapterHeading,
      chapterStart: chapterStartPending,
      paragraphs: buffer.slice(),
      pageNumber: pages.length + 1,
      totalPages: 0,
    });
    chapterStartPending = false;
    buffer = [];
    bufferLines = 0;
  };

  const lineCount = (s: string) =>
    Math.max(1, Math.ceil(s.length / PAGINATION_CHARS_PER_LINE));

  for (const p of paragraphs) {
    const isHeading = p.length <= 80 && (CHAPTER_HEADING.test(p) || CHAPTER_TITLED_HEADING.test(p) || ALL_CAPS_HEADING.test(p));
    if (isHeading) {
      flush();
      chapterHeading = p;
      chapterStartPending = true;
      continue;
    }

    // Guard against a single-paragraph wall of text: split it on sentence
    // ends into at-most-a-page pieces so it flows across pages instead of
    // being clamped or silently dropped.
    const maxChunk = PAGINATION_CHARS_PER_LINE * PAGINATION_LINES_PER_PAGE;
    const chunks =
      p.length > maxChunk
        ? p.match(new RegExp(`[^.!?\\n]{1,${maxChunk}}[.!?]+|[^.!?\\n]{1,${maxChunk}}`, 'g')) ?? [p]
        : [p];

    for (const chunk of chunks) {
      const lines = lineCount(chunk);
      if (bufferLines + lines > PAGINATION_LINES_PER_PAGE && buffer.length > 0) flush();
      buffer.push(chunk);
      bufferLines += lines;
    }
  }
  flush();

  const totalPages = pages.length;
  return pages.map((p) => ({ ...p, totalPages }));
}

export interface BookChapter { heading: string; text: string; }
export function splitChapters(text: string): BookChapter[] {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\f/g, '\n\n')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const paragraphs = normalized.split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
  const chapters: BookChapter[] = [];
  let current: BookChapter = { heading: '', text: '' };
  const push = () => { if (current.text.trim()) chapters.push({ heading: current.heading, text: current.text.trim() }); };
  for (const p of paragraphs) {
    const isHeading = p.length <= 80 && (CHAPTER_HEADING.test(p) || CHAPTER_TITLED_HEADING.test(p) || ALL_CAPS_HEADING.test(p));
    if (isHeading) { push(); current = { heading: p, text: '' }; }
    else { current.text += (current.text ? '\n\n' : '') + p; }
  }
  push();
  return chapters.length > 0 ? chapters : [{ heading: '', text: normalized }];
}

/**
 * Client fetch: full plain text of a Gutenberg book via our proxy route.
 * Texts are kept in IndexedDB, so reopening a volume in a later session (or
 * offline) doesn't download it again.
 */
export async function fetchGutenbergText(id: number): Promise<string | null> {
  const cached = await readCachedText(id);
  if (cached) return cached;

  try {
    const res = await fetch(`/api/gutenberg?id=${id}`);
    if (!res.ok) return null;
    const data: { text?: unknown } = await res.json();
    const text = typeof data.text === 'string' && data.text.length > 0 ? data.text : null;
    if (text) void writeCachedText(id, text);
    return text;
  } catch {
    return null;
  }
}

/** Client fetch: page through the local 1000+ volume canon index. */
export async function fetchCanonBooks({ genre, q, page = 1, limit = 24 }: CanonQuery): Promise<CanonResult> {
  const params = new URLSearchParams();
  if (genre) params.set('genre', genre);
  if (q) params.set('q', q);
  params.set('page', String(page));
  params.set('limit', String(limit));

  try {
    const res = await fetch(`/api/canon?${params.toString()}`);
    if (!res.ok) throw new Error(`Canon API responded with ${res.status}`);
    const data: { books?: BookItem[]; total?: number; page?: number; limit?: number } = await res.json();
    return {
      books: Array.isArray(data.books) ? data.books : [],
      total: typeof data.total === 'number' ? data.total : 0,
      page: typeof data.page === 'number' ? data.page : page,
      limit: typeof data.limit === 'number' ? data.limit : limit,
    };
  } catch (err) {
    console.warn('Canon fetch failed:', err);
    return { books: [], total: 0, page, limit };
  }
}
