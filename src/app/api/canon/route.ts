import { NextRequest, NextResponse } from 'next/server';
import { queryCanon } from '@/lib/gutenbergCanon';

/**
 * GET /api/canon — page through the local Project Gutenberg canon index.
 * Query params: genre, q, page, limit.
 */
export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const genre = searchParams.get('genre') || undefined;
  const q = searchParams.get('q') || undefined;
  const page = parseInt(searchParams.get('page') || '1', 10) || 1;
  const limit = parseInt(searchParams.get('limit') || '24', 10) || 24;

  try {
    const result = queryCanon({ genre, q, page, limit });
    return NextResponse.json(result, {
      headers: {
        'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=604800',
      },
    });
  } catch (err) {
    console.error('API /api/canon error:', err);
    return NextResponse.json({ books: [], total: 0, page, limit }, { status: 500 });
  }
}
