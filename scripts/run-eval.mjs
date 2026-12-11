#!/usr/bin/env node
// Headless evaluation runner for summarizer models
// Run with: npx tsx scripts/run-eval.mjs

import { fetchGutenbergText, stripGutenbergBoilerplate, splitChapters } from '../src/lib/gutenberg.ts';
import { buildSummaryInput } from '../src/lib/ai/summaryPrompt.ts';
import { BookSummarizer, extractiveSummary } from '../src/lib/ai/summarizerCore.ts';
import { scoreSummary } from '../src/lib/ai/evalMetrics.ts';
import fs from 'node:fs';

const BOOKS = [
  { id: 1342, title: 'Pride and Prejudice', author: 'Jane Austen' },
  { id: 2701, title: 'Moby Dick', author: 'Herman Melville' },
  { id: 2600, title: 'War and Peace', author: 'Leo Tolstoy' },
  { id: 84, title: 'Frankenstein', author: 'Mary Shelley' },
  { id: 11, title: 'Alice in Wonderland', author: 'Lewis Carroll' },
];

async function runEval() {
  console.log('Loading models...');
  const t5 = await BookSummarizer.load(undefined, 't5');
  const smol = await BookSummarizer.load(undefined, 'smollm2');
  console.log('Models loaded.');

  const results = [];

  for (const b of BOOKS) {
    console.log(`\n=== ${b.title} by ${b.author} ===`);
    const raw = await fetchGutenbergText(b.id);
    if (!raw) {
      console.log('  Failed to fetch');
      continue;
    }
    const text = stripGutenbergBoilerplate(raw);
    const bodies = splitChapters(text).map(c => c.text);
    const input = await buildSummaryInput({ id: 'pg-' + b.id, gutenbergId: b.id, title: b.title, author: b.author });
    if (!input) {
      console.log('  No summary input');
      continue;
    }

    const variants = [
      ['extractive', () => extractiveSummary(input.excerpt)],
      ['t5', () => t5.summarize({ title: b.title, author: b.author, excerpt: input.excerpt })],
      ['smollm2', () => smol.summarize({ title: b.title, author: b.author, excerpt: input.excerpt })],
    ];

    for (const [model, fn] of variants) {
      const t0 = performance.now();
      const out = await fn();
      const ms = Math.round(performance.now() - t0);
      const scores = scoreSummary(out, text, bodies);

      console.log(`  ${model}: ${ms}ms | grounding=${scores.grounding.toFixed(2)} spread=${scores.spread.toFixed(2)} rep=${scores.repetition.toFixed(2)} words=${scores.words}`);
      console.log(`    "${out.slice(0, 160)}..."`);

      results.push({
        book: b.title,
        author: b.author,
        model,
        ms,
        ...scores,
        summary: out,
      });
    }
  }

  // Write results
  fs.writeFileSync('eval-results.json', JSON.stringify(results, null, 2));
  console.log('\n\nResults written to eval-results.json');

  // Print comparison table
  console.log('\n=== SUMMARY TABLE ===');
  console.log('book,model,ms,grounding,spread,repetition,words');
  for (const r of results) {
    console.log(`${r.book},${r.model},${r.ms},${r.grounding.toFixed(2)},${r.spread.toFixed(2)},${r.repetition.toFixed(2)},${r.words}`);
  }

  // Per-model averages
  console.log('\n=== PER-MODEL AVERAGES ===');
  const byModel = {};
  for (const r of results) {
    if (!byModel[r.model]) byModel[r.model] = { n: 0, ms: 0, grounding: 0, spread: 0, repetition: 0, words: 0 };
    const m = byModel[r.model];
    m.n++;
    m.ms += r.ms;
    m.grounding += r.grounding;
    m.spread += r.spread;
    m.repetition += r.repetition;
    m.words += r.words;
  }
  for (const [model, m] of Object.entries(byModel)) {
    console.log(`${model}: ms=${Math.round(m.ms/m.n)} grounding=${(m.grounding/m.n).toFixed(2)} spread=${(m.spread/m.n).toFixed(2)} repetition=${(m.repetition/m.n).toFixed(2)} words=${Math.round(m.words/m.n)}`);
  }
}

runEval().catch(e => { console.error(e); process.exit(1); });