'use client';

import { useCallback, useRef } from 'react';
import type { BookItem } from '@/types/book';
import { summarizeChunk } from '@/lib/ai/nimSummary';

/** Pages bundled into one summary chunk — the same window the voice uses. */
export const SUMMARY_CHUNK_PAGES = 6;

/**
 * Six-page summary chunks through the NIM proxy, cached per chunk with a
 * running continuation note so later chunks stay consistent with earlier
 * ones. Shared by the full reader and the PDF reader so both audio programs
 * summarize the book the same way.
 */
export function useSpreadSummaries(pages: { paragraphs: string[] }[], book: BookItem | null) {
  const cacheRef = useRef<Map<number, string>>(new Map());

  const chunkCount = Math.max(0, Math.ceil(pages.length / SUMMARY_CHUNK_PAGES));

  const getSummaryText = useCallback(
    async (chunkIndex: number): Promise<string> => {
      const cached = cacheRef.current.get(chunkIndex);
      if (cached) return cached;
      if (!book) return '';

      const start = chunkIndex * SUMMARY_CHUNK_PAGES;
      const end = Math.min(start + SUMMARY_CHUNK_PAGES, pages.length);
      const parts: string[] = [];
      for (let i = start; i < end; i++) {
        const text = (pages[i]?.paragraphs ?? []).join(' ').trim();
        if (text) parts.push(text);
      }
      const chunk = parts.join(' ').replace(/\s+/g, ' ').trim();
      if (!chunk) return '';

  // Running continuation note from earlier chunks for coherence.
      let continuation = '';
      for (let i = 0; i < chunkIndex; i++) {
        const prev = cacheRef.current.get(i);
        if (prev) continuation = (continuation ? `${continuation} ` : '') + prev;
      }
      if (continuation.length > 3000) continuation = continuation.slice(-3000);

      try {
        const text = await summarizeChunk({
          title: book.title ?? '',
          author: book.author,
          chunk: chunk.slice(0, 9000),
          continuation,
        });
        cacheRef.current.set(chunkIndex, text);
        return text;
      } catch (err) {
        // On 429 (busy), wait and retry once; otherwise propagate the error.
        if (err instanceof Error && err.message?.includes('already being written')) {
          await new Promise((r) => setTimeout(r, 2000));
          const retry = await summarizeChunk({
            title: book.title ?? '',
            author: book.author,
            chunk: chunk.slice(0, 9000),
            continuation,
          });
          cacheRef.current.set(chunkIndex, retry);
          return retry;
        }
        throw err;
      }
    },
    [pages, book]
  );

  return { getSummaryText, chunkCount };
}