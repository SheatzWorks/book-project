import { BookItem, BookChapter } from '@/types/book';
import { REAL_CURATED_BOOKS } from '@/data/featuredBooks';

export interface OpenLibraryDoc {
  key: string;
  title: string;
  author_name?: string[];
  first_publish_year?: number;
  cover_i?: number;
  cover_id?: number;
  number_of_pages_median?: number;
  subject?: string[];
  isbn?: string[];
  publisher?: string[];
  first_sentence?: string[] | string;
}

export interface OpenLibraryWork {
  key: string;
  title: string;
  authors?: { name: string }[];
  first_publish_year?: number;
  cover_id?: number;
  cover_edition_key?: string;
  subject?: string[];
  edition_count?: number;
}

const GENRE_COLORS: Record<string, { cover: string; spine: string }> = {
  'Sci-Fi': { cover: '#0f172a', spine: '#0369a1' },
  'Literary Fiction': { cover: '#1c1917', spine: '#78350f' },
  'Classic Literature': { cover: '#172554', spine: '#1e3a8a' },
  'Philosophy': { cover: '#18181b', spine: '#854d0e' },
  'History': { cover: '#2e1065', spine: '#581c87' },
  'Mystery': { cover: '#09090b', spine: '#3f3f46' },
  'Fantasy': { cover: '#064e3b', spine: '#047857' },
  'Biography': { cover: '#1e1b4b', spine: '#4338ca' },
  'Science & Nature': { cover: '#022c22', spine: '#0f766e' },
  'Psychology': { cover: '#3b0764', spine: '#7e22ce' },
  'Adventure': { cover: '#451a03', spine: '#b45309' },
  'Poetry': { cover: '#262626', spine: '#525252' },
};

/**
 * Loose doc shape accepted by the mapper — covers both search docs
 * (OpenLibraryDoc) and subject works (OpenLibraryWork) plus the extra
 * fields the subject endpoint returns.
 */
export type OpenLibraryMappedDoc = Partial<
  OpenLibraryDoc &
    OpenLibraryWork & {
      publish_year?: number[];
      description?: string | { value?: string };
    }
>;

/**
 * Transforms an Open Library doc or work into our 3D-compatible BookItem
 * Real data only — no hash-derived fabrication.
 */
export function enrich(doc: OpenLibraryMappedDoc): BookItem {
  const title = doc.title || 'Untitled';
  const author = (doc.author_name?.[0] ?? doc.authors?.[0]?.name) || 'Unknown';
  const year = doc.first_publish_year;
  const id = `ol-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;

  // Use real data only; no hash-derived fabrication
  const isbn = doc.isbn?.[0] || '';

  // Real publisher from OL, or empty string
  const publisher = doc.publisher?.[0] || '';

  // Real page count from OL, or null
  const pages = doc.number_of_pages_median ?? null;

  const buyUrl = isbn ? `https://bookshop.org/book/${isbn}` : `https://www.amazon.com/s?k=${encodeURIComponent(title + ' ' + author)}&i=stripbooks`;

  // Derive a simple genre from subjects
  let genre = 'Classic Literature';
  if (doc.subject && Array.isArray(doc.subject)) {
    const subjectsLower = doc.subject.map((s: string) => s.toLowerCase());
    if (subjectsLower.some((s: string) => s.includes('science fiction') || s.includes('sci-fi'))) {
      genre = 'Sci-Fi';
    } else if (subjectsLower.some((s: string) => s.includes('philosophy'))) {
      genre = 'Philosophy';
    } else if (subjectsLower.some((s: string) => s.includes('mystery') || s.includes('detective'))) {
      genre = 'Mystery';
    } else if (subjectsLower.some((s: string) => s.includes('fantasy'))) {
      genre = 'Fantasy';
    }
  }

  const palette = GENRE_COLORS[genre] || { cover: '#181512', spine: '#8c5a2b' };

  // Build sampleExcerpt from real first_sentence only
  const firstSentence = Array.isArray(doc.first_sentence)
    ? doc.first_sentence[0]
    : typeof doc.first_sentence === 'string'
    ? doc.first_sentence
    : '';
  const chapters: BookChapter[] = firstSentence
    ? [{ heading: 'Opening line', paragraphs: [firstSentence] }]
    : [];

  return {
    id,
    title,
    author,
    coverUrl: (doc.cover_i ?? doc.cover_id) ? `https://covers.openlibrary.org/b/id/${doc.cover_i ?? doc.cover_id}-L.jpg` : '',
    rating: 0,
    reviewsCount: 0,
    price: 0,
    isKindleUnlimited: false,
    spineWidth: pages ? Math.max(0.14, Math.min(0.32, pages / 4000)) : 0.18,
    genre,
    description: doc.first_sentence?.[0] || `A work by ${author}${year ? ` published in ${year}` : ''}.`,
    pages: pages ?? undefined,
    pagesCount: pages ?? undefined,
    publishedYear: year,
    publisher,
    isbn,
    spineColor: palette.spine,
    coverColor: palette.cover,
    readingTime: pages ? `${Math.max(1, Math.round(pages / 50))}h ${Math.round((pages % 50) * 1.2)}m` : undefined,
    audioLength: undefined,
    bestsellerRank: '',
    sampleExcerpt: chapters.length
      ? { title: doc.title, subtitle: `First published in ${year ?? 'its original edition'} by ${author}`, chapters }
      : undefined,
    pdfUrl: `https://archive.org/search.php?query=title%3A%28${encodeURIComponent(title)}%29+AND+creator%3A%28${encodeURIComponent(author)}%29+AND+mediatype%3Atexts`,
    archiveOrgId: undefined,
    gutenbergId: undefined,
    buyUrl,
    inStock: true,
    formats: ['Hardcover', 'Paperback', 'Digital 3D Edition'] as const,
  };
}

/**
 * SERVER-SIDE subject fetch straight from Open Library. Used only by the
 * /api/books route (absolute upstream URL required). The route enriches the
 * result with full public-domain Gutenberg texts.
 */
export async function fetchBooksBySubjectDirect(
  subject: string = 'science_fiction',
  limit: number = 24,
  offset: number = 0
): Promise<BookItem[]> {
  try {
    const formattedSubject = subject.toLowerCase().replace(/\s+/g, '_');
    const url = `https://openlibrary.org/subjects/${encodeURIComponent(formattedSubject)}.json?limit=${limit}&offset=${offset}&details=true`;

    const res = await fetch(url, {
      signal: AbortSignal.timeout(7000),
      headers: { Accept: 'application/json' },
    });

    if (!res.ok) {
      throw new Error(`Open Library API responded with status ${res.status}`);
    }

    const data = await res.json();
    const works: OpenLibraryWork[] = data.works || [];

    const mapped = works
      .map((w) => enrich(w))
      .filter((b): b is BookItem => b !== null && b.coverUrl != null && b.coverUrl !== '');

    if (mapped.length > 0) {
      return mapped;
    }
  } catch (err) {
    console.warn('Open Library subject fetch failed or timed out:', err);
  }

  // No Open Library data available; return empty array
  return [];
}

/**
 * SERVER-SIDE search straight from Open Library. Used only by the /api/books
 * route (absolute upstream URL required).
 */
export async function searchOpenLibraryDirect(
  query: string,
  limit: number = 24,
  page: number = 1
): Promise<BookItem[]> {
  if (!query || query.trim() === '') return REAL_CURATED_BOOKS;

  try {
    const offset = (page - 1) * limit;
    const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=${limit}&offset=${offset}&fields=key,title,author_name,first_publish_year,cover_i,number_of_pages_median,subject,first_sentence,publisher,isbn`;

    const res = await fetch(url, {
      signal: AbortSignal.timeout(7000),
      headers: { Accept: 'application/json' },
    });

    if (!res.ok) throw new Error(`Search failed with status ${res.status}`);

    const data = await res.json();
    const docs: OpenLibraryDoc[] = data.docs || [];

    const mapped = docs
      .map((d) => enrich(d))
      .filter((b): b is BookItem => b !== null && b.coverUrl != null && b.coverUrl !== '');

    if (mapped.length > 0) return mapped;
  } catch (err) {
    console.warn('Open Library search failed:', err);
  }

  // No Open Library data available; return empty array
  return [];
}

/**
 * CLIENT subject fetch. Goes through our own /api/books route so the server
 * can enrich results with full public-domain Gutenberg texts and apply its
 * timeouts + curated fallbacks. (A relative URL is invalid on the server,
 * which is why the route uses the *Direct variants above instead.)
 */
export async function fetchBooksBySubject(
  subject: string = 'science_fiction',
  limit: number = 24,
  offset: number = 0
): Promise<BookItem[]> {
  try {
    const params = new URLSearchParams({
      subject: subject.toLowerCase().replace(/\s+/g, '_'),
      limit: String(limit),
      offset: String(offset),
    });
    const res = await fetch(`/api/books?${params.toString()}`, {
      signal: AbortSignal.timeout(15000),
      headers: { Accept: 'application/json' },
    });

    if (!res.ok) {
      throw new Error(`Catalog API responded with status ${res.status}`);
    }

    const data: { books?: BookItem[] } = await res.json();
    if (Array.isArray(data.books) && data.books.length > 0) {
      return data.books;
    }
  } catch (err) {
    console.warn('Catalog subject fetch failed or timed out, using curated archive:', err);
  }

  // No Open Library data available; return empty array
  return [];
}

/**
 * CLIENT search with pagination support. Routed through /api/books for canon
 * enrichment (full public-domain texts).
 */
export async function searchOpenLibrary(
  query: string,
  limit: number = 24,
  page: number = 1
): Promise<BookItem[]> {
  if (!query || query.trim() === '') return REAL_CURATED_BOOKS;

  try {
    const params = new URLSearchParams({
      q: query,
      limit: String(limit),
      page: String(page),
    });
    const res = await fetch(`/api/books?${params.toString()}`, {
      signal: AbortSignal.timeout(15000),
      headers: { Accept: 'application/json' },
    });

    if (!res.ok) throw new Error(`Search failed with status ${res.status}`);

    const data: { books?: BookItem[] } = await res.json();
    if (Array.isArray(data.books) && data.books.length > 0) return data.books;
  } catch (err) {
    console.warn('Catalog search failed, searching curated books:', err);
  }

  // No Open Library data available; return empty array
  return [];
}
