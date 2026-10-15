// One-off: adds gutenbergId to REAL_CURATED_BOOKS entries whose exact work
// exists in the Project Gutenberg canon, so readers serve the REAL unabridged
// text. Auto-matches by title+author; a manual map covers spelling variants.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'src', 'data', 'featuredBooks.ts');
const canon = JSON.parse(readFileSync(path.join(root, 'src/data/gutenberg-canon.json'), 'utf8'));
const src = readFileSync(file, 'utf8');

// Verified against gutendex.com/books/<id> (author-name spelling variants).
const MANUAL = {
  'ol-meditations': 2680, // Meditations — Marcus Aurelius, Emperor of Rome
  'ol-crime-punishment': 2554, // Crime and Punishment — Dostoyevsky, Fyodor
  'ol-art-of-war': 132, // The Art of War — Sunzi
  'ol-metamorphosis': 26298, // The Metamorphosis — Kafka, Franz
};

const norm = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
// The comma must be checked on the RAW string — norm() strips punctuation.
const surname = (a) => norm(a.includes(',') ? a.split(',')[0] : a.split(' ').pop());

const canonIndex = canon.map((e) => ({ id: e.id, t: norm(e.t), s: surname(e.a) }));

const entryRe = /id:\s*"([^"]+)"[\s\S]{0,200}?title:\s*"([^"]+)"[\s\S]{0,120}?author:\s*"([^"]+)"/g;
let out = src;
let linked = 0;

let m;
while ((m = entryRe.exec(src))) {
  const [, bookId, title, author] = m;
  if (/id:\s*"[^"]+",\s*\n\s*gutenbergId:/.test(src.slice(m.index, m.index + 120))) continue;

  let pgId = MANUAL[bookId];
  if (!pgId) {
    const ct = norm(title);
    const cs = surname(author);
    const hit = canonIndex.find(
      (e) => e.s === cs && (e.t === ct || e.t.startsWith(ct) || ct.startsWith(e.t) || e.t.includes(ct))
    );
    if (hit) pgId = hit.id;
  }
  if (!pgId) continue;

  // Insert right after the id line, matching its indentation.
  const idLineEnd = out.indexOf('\n', out.indexOf(`id: "${bookId}"`));
  const indent = /^[ \t]*/.exec(out.slice(idLineEnd + 1, idLineEnd + 20))[0];
  out = out.slice(0, idLineEnd + 1) + `${indent}gutenbergId: ${pgId},\n` + out.slice(idLineEnd + 1);
  linked++;
  console.log(`linked  ${bookId}  ->  pg-${pgId}`);
}

if (linked > 0) {
  writeFileSync(file, out);
}
console.log(`\n${linked} curated books linked to full Gutenberg texts`);
