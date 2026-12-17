'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { BookItem } from '@/types/book';
import { summarizeChunk } from '@/lib/ai/nimSummary';

/** Pages bundled into one summary chunk — the same window the voice uses. */
export const SUMMARY_CHUNK_PAGES = 6;

/** How many chunks ahead of the current one to generate in the background. */
const PREFETCH_AHEAD = 2;

/**
 * Windowed, deduplicated summary generation through the NIM proxy.
 *
 * Behaves like the TTS lookahead window: the chunk being read is generated
 * first, and the next few chunks are generated in the background so flipping
 * to them displays instantly. Duplicate requests for the same chunk (voice
 * + panel firing together) share one in-flight promise instead of hitting
 * the server twice. Failed chunks are dropped from the caches so a retry can
 * recover.
 */
export function useSpreadSummaries(pages: { paragraphs: string[] }[], book: BookItem | null) {
  const cacheRef = useRef<Map<number, string>>(new Map());
  const inFlightRef = useRef<Map<number, Promise<string>>>(new Map());
  const pagesRef = useRef(pages);
  const bookRef = useRef(book);
  const epochRef = useRef(0);
  // Bumped whenever a chunk lands in (or leaves) the cache so components
  // reading via peekSummaryText re-render and pick up prefetched summaries.
  const [cacheVersion, setCacheVersion] = useState(0);
  const bumpCache = useCallback(() => setCacheVersion((v) => v + 1), []);

  const chunkCount = Math.max(0, Math.ceil(pages.length / SUMMARY_CHUNK_PAGES));

  // Keep refs fresh without re-creating getSummaryText (identity stability
  // matters — it is a dependency of effects and the voice hook).
  useEffect(() => {
    pagesRef.current = pages;
    bookRef.current = book;
  });

  // A new book (or reloaded pages) invalidates every cache and in-flight map.
  useEffect(() => {
    epochRef.current++;
    cacheRef.current.clear();
    inFlightRef.current.clear();
  }, [book?.id]);

  /** Build the raw passage text for a chunk (empty when the chunk has none). */
  const chunkText = useCallback((chunkIndex: number): string => {
    const list = pagesRef.current;
    const start = chunkIndex * SUMMARY_CHUNK_PAGES;
    const end = Math.min(start + SUMMARY_CHUNK_PAGES, list.length);
    const parts: string[] = [];
    for (let i = start; i < end; i++) {
      const text = (list[i]?.paragraphs ?? []).join(' ').trim();
      if (text) parts.push(text);
    }
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }, []);

  /** Run one chunk through the API and record it in the cache. */
  const runChunk = useCallback(
    async (chunkIndex: number, epoch: number): Promise<string> => {
      const b = bookRef.current;
      const chunk = chunkText(chunkIndex);
      if (!b || !chunk) return '';

      // Running continuation note from earlier chunks for coherence.
      let continuation = '';
      for (let i = 0; i < chunkIndex; i++) {
        const prev = cacheRef.current.get(i);
        if (prev) continuation = (continuation ? `${continuation} ` : '') + prev;
      }
      if (continuation.length > 3000) continuation = continuation.slice(-3000);

      try {
        const text = await summarizeChunk({
          title: b.title ?? '',
          author: b.author,
          chunk: chunk.slice(0, 9000),
          continuation,
        });
        if (epochRef.current !== epoch) return text; // stale: do not cache
        cacheRef.current.set(chunkIndex, text);
        bumpCache();
        return text;
      } catch (err) {
        // Let a retry recover: drop this chunk from every cache.
        inFlightRef.current.delete(chunkIndex);
        cacheRef.current.delete(chunkIndex);
        bumpCache();
        throw err;
      }
    },
    [chunkText, bumpCache]
  );

  /** Resolve a chunk: cached, in-flight (shared), or freshly started. */
  const getSummaryText = useCallback(
    async (chunkIndex: number): Promise<string> => {
      const cached = cacheRef.current.get(chunkIndex);
      if (cached) return cached;
      if (!bookRef.current) return '';

      const existing = inFlightRef.current.get(chunkIndex);
      if (existing) return existing;

      const epoch = epochRef.current;
      const promise = runChunk(chunkIndex, epoch).finally(() => {
        if (inFlightRef.current.get(chunkIndex) === promise) {
          inFlightRef.current.delete(chunkIndex);
        }
      });
      inFlightRef.current.set(chunkIndex, promise);
      return promise;
    },
    [runChunk]
  );

  /** Kick off background generation for the chunks ahead of `fromChunk`. */
  const prefetchFrom = useCallback(
    (fromChunk: number) => {
      for (let i = fromChunk; i < fromChunk + PREFETCH_AHEAD; i++) {
        if (i >= chunkCount) return;
        if (cacheRef.current.has(i) || inFlightRef.current.has(i)) continue;
        void getSummaryText(i).catch(() => undefined);
      }
    },
    [chunkCount, getSummaryText]
  );

  /** Synchronous cache peek: the summary for a chunk if one is already done. */
  const peekSummaryText = useCallback((chunkIndex: number): string | undefined => {
    // Reading cacheVersion keeps this callback re-created when the cache
    // changes, so consumers that call it during render see fresh values.
    void cacheVersion;
    return cacheRef.current.get(chunkIndex);
  }, [cacheVersion]);

  return { getSummaryText, prefetchFrom, peekSummaryText, chunkCount };
}