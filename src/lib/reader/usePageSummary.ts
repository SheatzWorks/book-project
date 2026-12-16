'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { summarizeBook } from '@/lib/ai/summarizerClient';

/**
 * On-demand spread summaries for the standalone reader.
 *
 * Nothing runs automatically anymore: the reader calls `summarize()` when the
 * user presses the Summarize button, and `prefetch()` to warm the spread(s)
 * after the one being listened to while the voice reads the present one.
 * Three things make this reliable:
 *
 * 1. Everything is serialized through one module-level queue — the
 *    summarizer refuses overlapping runs, so parallel callers used to fail
 *    with "a summary is already being written".
 * 2. Results are cached per book/page/step, so a spread that was already
 *    summarized (including prefetched ones) shows instantly and the model is
 *    never re-run for it.
 * 3. Loading placeholder text is never summarized; a spread with too little
 *    real text is skipped rather than sent to the model.
 */
const MIN_SUMMARY_INPUT = 200;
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

/** The text a spread is summarized from: the left page and the page facing it. */
function spreadBody(pages: PageLike[], page: number, step: number): string {
  if (page < 0 || page >= pages.length) return '';
  const end = Math.min(page + step - 1, pages.length - 1);
  const left = pages[page]?.paragraphs?.join(' ') ?? '';
  const right = end > page ? pages[end]?.paragraphs?.join(' ') ?? '' : '';
  return [left, right]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function usePageSummary(
  pages: PageLike[],
  page: number,
  step: number,
  bookId: string,
  title: string
) {
  const [result, setResult] = useState<{ key: string; text: string } | null>(null);
  const [queuedKey, setQueuedKey] = useState('');
  const alive = useRef(true);
  const latestKeyRef = useRef('');

  const body = useMemo(() => spreadBody(pages, page, step), [pages, page, step]);
  const ready = body.length >= MIN_SUMMARY_INPUT && bookId !== '';
  const key = ready ? `${bookId}|${page}|${step}` : '';

  useEffect(() => {
    latestKeyRef.current = key;
  }, [key]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Render-time derivation: cached results show instantly, the queued or
  // in-flight spread shows the writing state, anything else shows empty.
  const cached = key ? cache.get(key) : undefined;
  const text = cached ?? (ready && result?.key === key ? result.text : '');
  const busy = Boolean(key) && !cached && (queuedKey === key || pending.has(key));

  const request = useCallback(
    (targetKey: string, bodyText: string, display: boolean) => {
      if (bodyText.length < MIN_SUMMARY_INPUT) return;
      if (cache.has(targetKey) || pending.has(targetKey)) return;
      pending.add(targetKey);
      setQueuedKey(targetKey);
      void enqueue(async () => {
        try {
          const summary = await summarizeBook(
            { excerpt: bodyText.slice(0, MAX_SUMMARY_INPUT), title },
            undefined,
            undefined
          );
          if (cache.size >= CACHE_LIMIT) {
            cache.delete(cache.keys().next().value as string);
          }
          cache.set(targetKey, summary);
          // A prefetched spread becomes visible the moment the reader turns
          // to it (its key is now the latest), even without a button press.
          if (display || latestKeyRef.current === targetKey) {
            if (alive.current) setResult({ key: targetKey, text: summary });
          }
        } catch {
          if (display && alive.current) {
            setResult({
              key: targetKey,
              text: 'Summary unavailable for this spread — press Summarize to retry.',
            });
          }
        } finally {
          pending.delete(targetKey);
          setQueuedKey((cur) => (cur === targetKey ? '' : cur));
        }
      });
    },
    [title]
  );

  /** Summarize the spread currently on screen (the Summarize button). */
  const summarize = useCallback(() => {
    if (!ready || !key) return;
    request(key, body, true);
  }, [ready, key, body, request]);

  /** Warm a spread's summary into the cache without displaying it. */
  const prefetch = useCallback(
    (targetPage: number) => {
      if (bookId === '') return;
      const targetBody = spreadBody(pages, targetPage, step);
      if (targetBody.length < MIN_SUMMARY_INPUT) return;
      request(`${bookId}|${targetPage}|${step}`, targetBody, false);
    },
    [bookId, pages, step, request]
  );

  return { text, busy, summarize, prefetch };
}