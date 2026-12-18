import { NextRequest, NextResponse } from 'next/server';
import { fetchBooksBySubjectDirect, searchOpenLibraryDirect } from '@/lib/openLibrary';
import { findCanonMatch } from '@/lib/gutenbergCanon';
import type { BookItem } from '@/types/book';

function withCanonText(book: BookItem): BookItem {
  if (book.gutenbergId) return book;
  const match = findCanonMatch(book.title, book.author, book.publishedYear);
  if (!match) return book;
  return {
    ...book,
    gutenbergId: match.id,
    buyUrl: book.buyUrl ?? `https://www.gutenberg.org/ebooks/${match.id}`,
  };
}

function enrich(books: BookItem[]): BookItem[] {
  return books.map(withCanonText);
}

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const q = searchParams.get('q');
  const subject = searchParams.get('subject');
  const parsedLimit = parseInt(searchParams.get('limit') || '24', 10);
  const limit = Number.isFinite(parsedLimit) ? Math.min(Math.max(1, parsedLimit), 100) : 24;
  const parsedOffset = parseInt(searchParams.get('offset') || '0', 10);
  const offset = Number.isFinite(parsedOffset) ? Math.max(0, parsedOffset) : 0;
  const parsedPage = parseInt(searchParams.get('page') || '1', 10);
  const page = Number.isFinite(parsedPage) ? Math.max(1, parsedPage) : 1;

  try {
    if (q && q.trim() !== '') {
      const results = await searchOpenLibraryDirect(q, limit, page);
      return NextResponse.json({ books: enrich(results), total: results.length, page, limit });
    }

    if (subject && subject !== 'All') {
      const results = await fetchBooksBySubjectDirect(subject, limit, offset);
      return NextResponse.json({ books: enrich(results), total: results.length, offset, limit });
    }

    return NextResponse.json({ books: [], total: 0, offset, limit });
  } catch (err) {
    console.error('API /api/books error:', err);
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json({ books: [], total: 0, error: message });
  }
}
