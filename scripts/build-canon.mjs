#!/usr/bin/env node
/**
 * Builds src/data/gutenberg-canon.json — a local index of 1000+ real,
 * fully-readable public-domain books from Project Gutenberg (via Gutendex).
 *
 * Run: node scripts/build-canon.mjs
 * Network: requires outbound access to gutendex.com once; the generated JSON
 * is committed and served statically afterwards.
 */
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data', 'gutenberg-canon.json');
const TARGET = 1500; // collect this many English texts (index keeps >= 1000 after filtering)
const MAX_PAGES = 70; // Gutendex page cap (safety valve)
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

/** Genre buckets matching the storefront's category tabs (order matters). */
const GENRE_RULES = [
  [/science fiction|sci-?fi|space opera|dystopi|utopi|astronaut|space travel|future war/i, 'Sci-Fi'],
  [/fantasy|fairy|magic|myth|legend|folklore|occult|supernatural|ghost/i, 'Fantasy'],
  [/mystery|detective|crime|murder|sherlock|thief|whodunit|clue/i, 'Mystery'],
  [/philosoph|ethic|metaphysic|logic|religion|theolog|bible|gospel|christ|sermon|devotional/i, 'Philosophy'],
  [/histor|war|revolution|biograph|memoir|ancient|medieval|archaeolog/i, 'History'],
  [/psycholog|psychiatr|hypnosis|mental hygiene/i, 'Psychology'],
  [/adventure|travel|voyage|naval|pirate|exploration|mountaineer|shipwreck/i, 'Adventure'],
  [/poetry|poem|sonnet|verse|essay|epistolary|letters/i, 'Literary Fiction'],
];

function deriveGenre(entry) {
  const hay = [
    ...(entry.subjects || []),
    ...(entry.bookshelves || []),
    ...(entry.categories || []),
  ].join(' · ');
  for (const [re, genre] of GENRE_RULES) {
    if (re.test(hay)) return genre;
  }
  return 'Classic Literature';
}

function cleanDescription(entry) {
  const subjects = (entry.subjects || []).slice(0, 4);
  const raw = subjects.length
    ? subjects.join(' · ')
    : (entry.bookshelves || []).slice(0, 3).join(' · ');
  return raw.replace(/\s*--\s*/g, ' — ').slice(0, 240);
}

const seen = new Set();
const collected = [];

async function fetchPage(pageNum) {
  try {
    const res = await fetch(`https://gutendex.com/books/?page=${pageNum}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    console.error(`page ${pageNum} failed: ${err.message}`);
    return null;
  }
}

// Fetch pages in small concurrent batches — much faster than sequential.
let pageNum = 1;
let hasNext = true;
const PAGE_BATCH = 8;
while (collected.length < TARGET && pageNum <= MAX_PAGES && hasNext) {
  const pages = [];
  for (let i = 0; i < PAGE_BATCH && pageNum + i <= MAX_PAGES; i++) pages.push(pageNum + i);
  pageNum += PAGE_BATCH;

  const batch = await Promise.all(pages.map(fetchPage));
  for (const data of batch) {
    if (!data) continue;
    const results = data.results || [];
    if (results.length === 0) { hasNext = false; continue; }
    if (!data.next) hasNext = false;

    for (const b of results) {
      if (b.media_type !== 'Text') continue;
      if (!(b.languages || []).includes('en')) continue;
      const cover = b.formats && b.formats['image/jpeg'];
      if (!cover || !cover.startsWith('http')) continue;

      const title = (b.title || '').trim();
      if (!title) continue;
      const author = (b.authors && b.authors[0] && b.authors[0].name) || 'Anonymous';
      const key = `${title.toLowerCase()}|${author.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);

      collected.push({
        id: b.id,
        t: title.slice(0, 160),
        a: author.slice(0, 80),
        g: deriveGenre(b),
        c: cover,
        d: cleanDescription(b),
        k: b.download_count || 0,
      });
    }
  }
  process.stdout.write(`pages ${pages[0]}-${pages[pages.length - 1]}: ${collected.length} collected\n`);
  await delay(150);
}

// Most-downloaded first: page 1 of the canon becomes the popular canon.
collected.sort((x, y) => y.k - x.k);

// Strip the download-count key used for sorting before writing the catalog.
for (const entry of collected) delete entry.k;
const canon = collected;
if (canon.length < 1000) {
  console.error(`FATAL: only ${canon.length} books collected (need >= 1000).`);
  process.exit(1);
}

await writeFile(OUT, JSON.stringify(canon));
const bytes = JSON.stringify(canon).length;
const genres = {};
for (const e of canon) genres[e.g] = (genres[e.g] || 0) + 1;
console.log(`\nwrote ${canon.length} books (${(bytes / 1024).toFixed(0)} KB) -> ${OUT}`);
console.log('genre spread:', genres);
console.log('top 5:', canon.slice(0, 5).map((e) => `${e.t} — ${e.a}`).join(' | '));
