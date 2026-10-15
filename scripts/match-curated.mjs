// One-off: match REAL_CURATED_BOOKS against the Gutenberg canon so curated
// classics can be cross-linked to full public-domain texts (gutenbergId).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const canon = JSON.parse(readFileSync(path.join(root, 'src/data/gutenberg-canon.json'), 'utf8'));
const src = readFileSync(path.join(root, 'src/data/featuredBooks.ts'), 'utf8');

const norm = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
// Canon authors use inverted "Last, First" format; curated uses "First Last".
// The comma must be checked on the RAW string — norm() strips punctuation.
const surname = (a) => {
  const raw = a.includes(',') ? a.split(',')[0] : a.split(' ').pop();
  return norm(raw);
};

// Extract id/title/author triples from the TS source.
const entryRe = /id:\s*"([^"]+)"[\s\S]{0,200}?title:\s*"([^"]+)"[\s\S]{0,120}?author:\s*"([^"]+)"/g;
const curated = [];
let m;
while ((m = entryRe.exec(src))) {
  curated.push({ id: m[1], title: m[2], author: m[3], hasGutenbergId: false });
}
console.log(`parsed ${curated.length} curated books`);

// Titles in the canon, normalized for prefix matching.
const canonIndex = canon.map((e) => ({ id: e.id, t: norm(e.t), a: e.a, s: surname(e.a) }));

for (const c of curated) {
  const ct = norm(c.title);
  const cs = surname(c.author);
  const candidates = canonIndex.filter(
    (e) => e.s === cs && (e.t === ct || e.t.startsWith(ct) || ct.startsWith(e.t) || e.t.includes(ct))
  );
  if (candidates.length > 0) {
    console.log(`MATCH  ${c.id}  "${c.title}" by ${c.author}  ->  pg-${candidates[0].id}  ("${canon.find((e) => e.id === candidates[0].id).t}")`);
  } else {
    console.log(`  ---  ${c.id}  "${c.title}" by ${c.author}`);
  }
}
