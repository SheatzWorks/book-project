import { NextRequest, NextResponse } from 'next/server';

/**
 * GET /api/cover?id=<n> — the Project Gutenberg cover for one ebook.
 *
 * The 3D book renderer uploads covers as WebGL textures, and textures require
 * CORS: gutenberg.org serves the images without an
 * Access-Control-Allow-Origin header, so loading them straight from the
 * renderer always failed and every Gutenberg volume fell back to a procedural
 * cover. Serving them same-origin fixes that (and keeps the catalog working if
 * gutenberg.org is slow). Only numeric ebook ids are accepted, so this can not
 * be used as an open proxy.
 */

const UPSTREAM_COVER = (id: number) =>
  `https://www.gutenberg.org/cache/epub/${id}/pg${id}.cover.medium.jpg`;

export async function GET(request: NextRequest) {
  const id = parseInt(request.nextUrl.searchParams.get('id') || '', 10);
  if (!Number.isInteger(id) || id <= 0 || id > 1000000) {
    return NextResponse.json({ error: 'Invalid Project Gutenberg id' }, { status: 400 });
  }

  try {
    const res = await fetch(UPSTREAM_COVER(id), {
      signal: AbortSignal.timeout(12000),
      headers: {
        Accept: 'image/*,*/*',
        'User-Agent':
          'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
      },
    });

    if (!res.ok) {
      return new NextResponse(null, { status: 404 });
    }

    const body = await res.arrayBuffer();
    return new NextResponse(body, {
      headers: {
        'Content-Type': res.headers.get('content-type') || 'image/jpeg',
        'Cache-Control': 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=2592000',
      },
    });
  } catch {
    return new NextResponse(null, { status: 502 });
  }
}
