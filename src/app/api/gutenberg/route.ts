import { NextRequest, NextResponse } from 'next/server';
import { stripGutenbergBoilerplate } from '@/lib/gutenberg';

/**
 * GET /api/gutenberg?id=<n> — full plain text of one Project Gutenberg
 * book, license boilerplate stripped. Cached hard: public-domain texts
 * never change.
 */

const UPSTREAM_URLS = (id: number) => [
  `https://www.gutenberg.org/cache/epub/${id}/pg${id}.txt`,
  `https://www.gutenberg.org/files/${id}/${id}-0.txt`,
  `https://www.gutenberg.org/files/${id}/${id}.txt`,
];

export async function GET(request: NextRequest) {
  const id = parseInt(request.nextUrl.searchParams.get('id') || '', 10);
  if (!Number.isInteger(id) || id <= 0 || id > 1000000) {
    return NextResponse.json({ error: 'Invalid Project Gutenberg id' }, { status: 400 });
  }

  try {
    let raw: string | null = null;
    for (const url of UPSTREAM_URLS(id)) {
      try {
        const res = await fetch(url, {
          signal: AbortSignal.timeout(15000),
          // Some CDNs in front of gutenberg.org throttle default runtime
          // user agents; a normal browser UA keeps full-text fetches reliable.
          headers: {
            Accept: 'text/plain,*/*',
            'User-Agent':
              'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
          },
        });
        if (res.ok) {
          raw = await res.text();
          break;
        }
      } catch {
        // try the next mirror path
      }
    }

    if (!raw) {
      return NextResponse.json({ error: 'Full text unavailable for this volume' }, { status: 502 });
    }

    const text = stripGutenbergBoilerplate(raw);
    return NextResponse.json(
      { id, text },
      {
        headers: {
          'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
        },
      }
    );
  } catch (err) {
    console.error('API /api/gutenberg error:', err);
    return NextResponse.json({ error: 'Failed to load full text' }, { status: 502 });
  }
}
