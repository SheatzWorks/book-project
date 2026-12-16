'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { summarizeBook } from '@/lib/ai/summarizerClient';

/**
 * Spread summaries for the standalone reader.
 *
 * The panel always describes what is on screen: the present page and the page
 * facing it (the spread), not the whole book. Three things make this reliable:
 *
 * 1. Requests are serialized through a module-level queue — the summarizer
 *    refuses overlapping runs, so two quick page turns used to reject the
 *    second request with "a summary is already being written" and the panel
 *    fell back to "Summary unavailable".
 * 2. Results are memoized per book/page/step, so flipping back is instant and
 *    the model is never re-run for a spread already summarized.
 * 3. The loading placeholder ("Fetching the unabridged public-domain text…")
 *    is never summarized — the real paginated text replaces it moments later
 *    and re-runs this hook.
 *
 * All display state is derived in render (cache/pending reads + the last
 * result keyed by spread), so the effect never calls setState synchronously.
 */
const MAX_SUMMARY_INPUT = 4200;
const CACHE_LIMIT = 240;

const cache = new Map<string, string>();
const pending = new Set<string>();
let chain: Promise<unknown> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = chain.then(task, task);
  chain = run.catch(() => undefined);
  return run;
}

interface PageLike {
  paragraphs: string[];
  chapterHeading?: string;
}

export function usePageSummary(
  pages: PageLike[],
  page: number,
  step: number,
  bookId: string,
  title: string
) {
  // The last completed summary, keyed by spread so a late finish for an old
  // page never paints over the current one.
  const [result, setResult] = useState<{ key: string; text: string } | null>(null);
  const latestKeyRef = useRef('');

  // The text the spread is summarized from. Memoized so the effect below does
  // not re-fire on unrelated renders.
  const body = useMemo(() => {
    if (pages.length === 0) return '';
    const end = Math.min(page + step - 1, pages.length - 1);
    const left = pages[page]?.paragraphs?.join(' ') ?? '';
    const right = end > page ? pages[end]?.paragraphs?.join(' ') ?? '' : '';
    return [left, right]
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  }, [pages, page, step]);

  // Below this length the page is still the loading placeholder (or a stub) —
  // never hand it to the summarizer.
  const ready = body.length >= 200 && bookId !== '';
  const key = ready ? `${bookId}|${page}|${step}` : '';

  // Render-time derivation: cached results show instantly, queued/in-flight
  // spreads show the writing state, anything else resets to empty.
  const cached = key ? cache.get(key) : undefined;
  const queued = key ? pending.has(key) : false;
  const busy = Boolean(ready) && !cached && queued;
  const text = cached ?? (ready && result?.key === key ? result.text : '');

  useEffect(() => {
    if (!key) {
      latestKeyRef.current = '';
      return;
    }
    latestKeyRef.current = key;
    if (cached || pending.has(key)) return;

    pending.add(key);
    let alive = true;
    void enqueue(async () => {
      try {
        const summary = await summarizeBook(
          { excerpt: body.slice(0, MAX_SUMMARY_INPUT), title },
          undefined,
          undefined
        );
        if (cache.size >= CACHE_LIMIT) {
          cache.delete(cache.keys().next().value as string);
        }
        cache.set(key, summary);
        if (alive && latestKeyRef.current === key) setResult({ key, text: summary });
      } catch {
        if (alive && latestKeyRef.current === key) {
          setResult({
            key,
            text: 'Summary unavailable for this spread — turn the page and back to retry.',
          });
        }
      } finally {
        pending.delete(key);
      }
    });

    return () => {
      alive = false;
    };
  }, [key, cached, body, title]);

  return { text, busy };
}
