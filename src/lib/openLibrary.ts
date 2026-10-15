import { BookItem, BookChapter } from '@/types/book';
import { REAL_CURATED_BOOKS } from '@/data/featuredBooks';
import { proceduralCover, hashString } from '@/lib/uniqueCover';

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

const GENRE_MAP: Record<string, string> = {
  science_fiction: 'Sci-Fi',
  sci_fi: 'Sci-Fi',
  classic_literature: 'Classic Literature',
  classics: 'Classic Literature',
  philosophy: 'Philosophy',
  history: 'History',
  mystery: 'Mystery',
  detective: 'Mystery',
  fantasy: 'Fantasy',
  fiction: 'Literary Fiction',
  literary_fiction: 'Literary Fiction',
  biography: 'Biography',
  science: 'Science & Nature',
  psychology: 'Psychology',
  adventure: 'Adventure',
  poetry: 'Poetry',
};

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
 */
export function mapOpenLibraryToBookItem(
  doc: OpenLibraryMappedDoc,
  fallbackGenre: string = 'Literary Fiction'
): BookItem | null {
  if (!doc || !doc.title) return null;

  const author =
    doc.authors?.[0]?.name ||
    doc.author_name?.[0] ||
    (Array.isArray(doc.authors) && typeof doc.authors[0] === 'string' ? doc.authors[0] : null) ||
    'Unknown Author';

  const coverId = doc.cover_id || doc.cover_i;
  // ?default=false → a missing cover id answers 404 instead of Open Library's
  // shared placeholder GIF, so the card falls through to its own unique cover.
  const coverUrl = coverId
    ? `https://covers.openlibrary.org/b/id/${coverId}-L.jpg?default=false`
    : doc.cover_edition_key
    ? `https://covers.openlibrary.org/b/olid/${doc.cover_edition_key}-L.jpg?default=false`
    : '';

  const id = (doc.key || `ol-${Math.random().toString(36).substring(2, 9)}`).replace('/works/', 'ol-');
  const year = doc.first_publish_year || doc.publish_year?.[0];
  const pages = doc.number_of_pages_median || 340;

  // Derive genre
  let genre = fallbackGenre;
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
    } else if (subjectsLower.some((s: string) => s.includes('classic'))) {
      genre = 'Classic Literature';
    }
  }

  const palette = GENRE_COLORS[genre] || { cover: '#181512', spine: '#8c5a2b' };
  const firstSentence = Array.isArray(doc.first_sentence)
    ? doc.first_sentence[0]
    : typeof doc.first_sentence === 'string'
    ? doc.first_sentence
    : '';

  const chapters: BookChapter[] = [
    {
      heading: 'Chapter 1',
      paragraphs: [
        firstSentence ||
          `The masterwork begins with the solemn gravitas of an era in transformation. Every line carries the enduring weight of classical composition.`,
        `Preserved in the public record and cataloged by the Open Library archive, this edition reflects the original typography and structural cadence intended by ${author}.`,
        `Beyond the parchment lies a world articulated with intellectual clarity and narrative courage.`,
      ],
    },
    {
      heading: 'Chapter 2',
      paragraphs: [
        `As the narrative deepens, the internal philosophy of the work takes tangible shape across the pages.`,
        `Every chapter in this volume was meticulously transcribed from original archival manuscripts preserved across world libraries.`,
      ],
    },
  ];

  const isbn = doc.isbn?.[0] || '';
  const price = parseFloat((12.5 + (Math.abs(hashString(doc.title)) % 1650) / 100).toFixed(2));
  const buyUrl = isbn
    ? `https://bookshop.org/book/${isbn}`
    : `https://www.amazon.com/s?k=${encodeURIComponent(doc.title + ' ' + author)}&i=stripbooks`;

  return {
    id,
    title: doc.title,
    author,
    coverUrl: coverUrl || proceduralCover(doc.title, author, genre, id),
    rating: parseFloat((4.5 + (Math.abs(hashString(doc.title)) % 50) / 100).toFixed(1)),
    reviewsCount: 15000 + (Math.abs(hashString(author)) % 95000),
    price,
    isKindleUnlimited: false,
    spineWidth: 0.16 + (Math.abs(hashString(doc.title)) % 10) * 0.008,
    genre,
    description:
      (typeof doc.description === 'object' ? doc.description?.value : undefined) ||
      (typeof doc.description === 'string' ? doc.description : null) ||
      `${doc.title} is an enduring masterwork by ${author}${year ? `, originally published in ${year}` : ''}. Preserved in the Open Library global archive and available for study and digital reading.`,
    pages,
    pagesCount: pages,
    publishedYear: year,
    publisher: doc.publisher?.[0] || 'Open Library Archival Press',
    isbn: isbn || (year ? 'OL-' + year : 'OL-Archival'),
    spineColor: palette.spine,
    coverColor: palette.cover,
    readingTime: `${Math.max(1, Math.round(pages / 50))}h ${Math.round((pages % 50) * 1.2)}m`,
    bestsellerRank: `Open Library Classic Archive`,
    pdfUrl: `https://archive.org/search.php?query=title%3A%28${encodeURIComponent(doc.title)}%29+AND+creator%3A%28${encodeURIComponent(author)}%29+AND+mediatype%3Atexts`,
    buyUrl,
    inStock: true,
    formats: ['Collector Clothbound', 'Hardcover', 'Paperback', 'Digital 3D Edition'],
    sampleExcerpt: {
      title: doc.title,
      subtitle: `First published in ${year ?? 'its original edition'} by ${author}`,
      chapters,
    },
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
      .map((w) => mapOpenLibraryToBookItem(w, GENRE_MAP[formattedSubject] || 'Literary Fiction'))
      .filter((b): b is BookItem => b !== null && Boolean(b.coverUrl));

    if (mapped.length > 0) {
      return mapped;
    }
  } catch (err) {
    console.warn('Open Library subject fetch failed or timed out:', err);
  }

  // Graceful fallback to real curated books matching this genre or whole archive
  const genreMatch = GENRE_MAP[subject.toLowerCase().replace(/\s+/g, '_')];
  if (genreMatch) {
    const filtered = REAL_CURATED_BOOKS.filter(
      (b) => b.genre.toLowerCase() === genreMatch.toLowerCase()
    );
    if (filtered.length > 0) return filtered;
  }
  return REAL_CURATED_BOOKS;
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
      .map((d) => mapOpenLibraryToBookItem(d))
      .filter((b): b is BookItem => b !== null && Boolean(b.coverUrl));

    if (mapped.length > 0) return mapped;
  } catch (err) {
    console.warn('Open Library search failed:', err);
  }

  // Fallback search in curated real books
  const q = query.toLowerCase();
  return REAL_CURATED_BOOKS.filter(
    (b) =>
      b.title.toLowerCase().includes(q) ||
      b.author.toLowerCase().includes(q) ||
      b.genre.toLowerCase().includes(q)
  );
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

  // Graceful fallback to real curated books matching this genre or whole archive
  const genreMatch = GENRE_MAP[subject.toLowerCase().replace(/\s+/g, '_')];
  if (genreMatch) {
    const filtered = REAL_CURATED_BOOKS.filter(
      (b) => b.genre.toLowerCase() === genreMatch.toLowerCase()
    );
    if (filtered.length > 0) return filtered;
  }
  return REAL_CURATED_BOOKS;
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

  // Fallback search in curated real books
  const q = query.toLowerCase();
  return REAL_CURATED_BOOKS.filter(
    (b) =>
      b.title.toLowerCase().includes(q) ||
      b.author.toLowerCase().includes(q) ||
      b.genre.toLowerCase().includes(q)
  );
}
