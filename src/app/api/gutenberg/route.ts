import { NextRequest, NextResponse } from 'next/server';
import { stripGutenbergBoilerplate } from '@/lib/gutenberg';
import { getOrLoadText } from '@/lib/serverTextCache';

const UPSTREAM_URLS = (id: number) => [
  `https://www.gutenberg.org/cache/epub/${id}/pg${id}.txt`,
  // Newer uploads only ship the `.utf8` variant; older ones only the bare
  // files pattern. Trying both (plus the legacy non-suffixed file) lets
  // volumes that 404'd before resolve to their full text.
  `https://www.gutenberg.org/cache/epub/${id}/pg${id}.txt.utf8`,
  `https://www.gutenberg.org/files/${id}/${id}-0.txt`,
  `https://www.gutenberg.org/files/${id}/${id}.txt`,
];

const hits = new Map<string, { n: number; t: number }>();

function limited(ip: string) {
  const now = Date.now();
  if (hits.size > 500) {
    for (const [k, v] of hits.entries()) {
      if (now - v.t > 60_000) hits.delete(k);
    }
  }
  const e = hits.get(ip);
  if (!e || now - e.t > 60_000) {
    hits.set(ip, { n: 1, t: now });
    return false;
  }
  e.n++;
  return e.n > 30;
}

function decode(buf: ArrayBuffer, ct: string | null) {
  const m = /charset=([\w-]+)/i.exec(ct ?? '');
  try {
    return new TextDecoder(m?.[1] ?? 'utf-8', { fatal: !m }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

export async function GET(req: NextRequest) {
  const id = Number(req.nextUrl.searchParams.get('id'));
  if (!Number.isInteger(id) || id <= 0 || id > 1_000_000)
    return NextResponse.json({ error: 'Invalid id' }, { status: 400 });
  const ip = req.headers.get('x-forwarded-for') ?? 'local';
  if (limited(ip)) return NextResponse.json({ error: 'Rate limited' }, { status: 429 });
  const text = await getOrLoadText(id, async () => {
    for (const url of UPSTREAM_URLS(id)) {
      try {
        const res = await fetch(url, {
          signal: AbortSignal.timeout(15000),
          headers: { 'User-Agent': 'Bibliotheca3D/1.0 (open-source library; contact via repo)' }
        });
        if (!res.ok) continue;
        const stripped = stripGutenbergBoilerplate(decode(await res.arrayBuffer(), res.headers.get('content-type')));
        if (stripped.length >= 500) return stripped;
      } catch { continue; }
    }
    return null;
  });
  if (!text) return NextResponse.json({ error: 'Not found' }, { status: 502 });
  return NextResponse.json({ id, text }, { headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' } });
}
