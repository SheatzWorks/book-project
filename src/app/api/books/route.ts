import { NextRequest, NextResponse } from 'next/server';
import { fetchBooksBySubject, searchOpenLibrary } from '@/lib/openLibrary';
import { REAL_CURATED_BOOKS } from '@/data/featuredBooks';

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const q = searchParams.get('q');
  const subject = searchParams.get('subject');
  const limit = Math.min(parseInt(searchParams.get('limit') || '24', 10), 100);
  const offset = parseInt(searchParams.get('offset') || '0', 10);
  const page = parseInt(searchParams.get('page') || '1', 10);

  try {
    if (q && q.trim() !== '') {
      const results = await searchOpenLibrary(q, limit, page);
      return NextResponse.json({ books: results, total: results.length, page, limit });
    }

    if (subject && subject !== 'All') {
      const results = await fetchBooksBySubject(subject, limit, offset);
      return NextResponse.json({ books: results, total: results.length, offset, limit });
    }

    const start = offset;
    const paginatedCurated = REAL_CURATED_BOOKS.slice(start, start + limit);
    return NextResponse.json({
      books: paginatedCurated.length > 0 ? paginatedCurated : REAL_CURATED_BOOKS,
      total: REAL_CURATED_BOOKS.length,
    });
  } catch (err) {
    console.error('API /api/books error:', err);
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json({ books: REAL_CURATED_BOOKS, total: REAL_CURATED_BOOKS.length, error: message });
  }
}
