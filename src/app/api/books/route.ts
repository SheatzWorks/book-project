import { NextRequest, NextResponse } from 'next/server';
import { fetchBooksBySubject, searchOpenLibrary } from '@/lib/openLibrary';
import { REAL_CURATED_BOOKS } from '@/data/featuredBooks';

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const q = searchParams.get('q');
  const subject = searchParams.get('subject');
  const limit = parseInt(searchParams.get('limit') || '18', 10);

  try {
    if (q && q.trim() !== '') {
      const results = await searchOpenLibrary(q, limit);
      return NextResponse.json({ books: results, total: results.length });
    }

    if (subject && subject !== 'All') {
      const results = await fetchBooksBySubject(subject, limit);
      return NextResponse.json({ books: results, total: results.length });
    }

    return NextResponse.json({ books: REAL_CURATED_BOOKS, total: REAL_CURATED_BOOKS.length });
  } catch (err: any) {
    console.error('API /api/books error:', err);
    return NextResponse.json({ books: REAL_CURATED_BOOKS, total: REAL_CURATED_BOOKS.length, error: err.message });
  }
}
