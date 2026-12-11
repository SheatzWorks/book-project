'use client';

import { useState } from 'react';
import { fetchGutenbergText, stripGutenbergBoilerplate, splitChapters } from '@/lib/gutenberg';
import { buildSummaryInput } from '@/lib/ai/summaryPrompt';
import { BookSummarizer, extractiveSummary } from '@/lib/ai/summarizerCore';
import { scoreSummary } from '@/lib/ai/evalMetrics';
import type { BookItem } from '@/types/book';

interface EvalRow {
  book: string;
  model: string;
  ms: number;
  grounding: number;
  spread: number;
  repetition: number;
  words: number;
}

const BOOKS = [
  { id: 1342, title: 'Pride and Prejudice', author: 'Jane Austen' },
  { id: 2701, title: 'Moby Dick', author: 'Herman Melville' },
  { id: 2600, title: 'War and Peace', author: 'Leo Tolstoy' },
  { id: 84, title: 'Frankenstein', author: 'Mary Shelley' },
  { id: 11, title: 'Alice in Wonderland', author: 'Lewis Carroll' },
];

export default function EvalPage() {
  const [rows, setRows] = useState<EvalRow[]>([]);
  const [busy, setBusy] = useState(false);
  if (process.env.NODE_ENV !== 'development') return <p className="p-8">Eval is dev-only.</p>;

  async function run() {
    setBusy(true);
    setRows([]);
    const t5 = await BookSummarizer.load(undefined, 't5');
    const smol = await BookSummarizer.load(undefined, 'smollm2');
    const allResults = [];
    for (const b of BOOKS) {
      const raw = await fetchGutenbergText(b.id);
      if (!raw) continue;
      const text = stripGutenbergBoilerplate(raw);
      const bodies = splitChapters(text).map(c => c.text);
      const input = await buildSummaryInput({ id: 'pg-' + b.id, gutenbergId: b.id, title: b.title, author: b.author } as unknown as BookItem);
      if (!input) continue;
      const variants: [string, () => Promise<string> | string][] = [
        ['extractive', () => extractiveSummary(input.excerpt)],
        ['t5', () => t5.summarize({ title: b.title, author: b.author, excerpt: input.excerpt })],
        ['smollm2', () => smol.summarize({ title: b.title, author: b.author, excerpt: input.excerpt })],
      ];
      for (const [model, fn] of variants) {
        const t0 = performance.now();
        const out = await fn();
        const ms = Math.round(performance.now() - t0);
        const scores = scoreSummary(out, text, bodies);
        const row = { book: b.title, model, ms, ...scores };
        setRows(r => [...r, row]);
        allResults.push({ ...row, summary: out });
      }
      // Download partial results after each book
      const blob = new Blob([JSON.stringify(allResults, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `eval-results-${b.title.replace(/\s+/g, '-')}.json`;
      a.click();
      URL.revokeObjectURL(url);
    }
    // Final complete download
    const blob = new Blob([JSON.stringify(allResults, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'eval-results.json';
    a.click();
    URL.revokeObjectURL(url);
    setBusy(false);
  }

  return (
    <main className="p-8 text-[#2e261a]">
      <h1 className="font-serif text-2xl mb-4">Summarizer A/B</h1>
      <button onClick={run} disabled={busy} className="px-5 py-2 rounded-full bg-amber-400 font-semibold text-sm disabled:opacity-50">
        {busy ? 'Running…' : 'Run eval'}
      </button>
      <table className="mt-6 text-sm border-collapse">
        <thead>
          <tr>{['book','model','ms','grounding','spread','repetition','words'].map(h => <th key={h} className="border px-2 py-1 text-left">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td className="border px-2 py-1">{r.book}</td><td className="border px-2 py-1">{r.model}</td>
              <td className="border px-2 py-1">{r.ms}</td>
              <td className="border px-2 py-1">{r.grounding.toFixed(2)}</td>
              <td className="border px-2 py-1">{r.spread.toFixed(2)}</td>
              <td className="border px-2 py-1">{r.repetition.toFixed(2)}</td>
              <td className="border px-2 py-1">{r.words}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}