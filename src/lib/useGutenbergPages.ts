'use client';

import { useEffect, useMemo, useState } from 'react';
import type { BookItem } from '@/types/book';
import type { PageContent } from '@/components/books/textures';
import { generateReadableBookPages } from '@/lib/bookReaderContent';
import { fetchGutenbergText, paginateBookText } from '@/lib/gutenberg';

/**
 * Shared caches keyed by book.id so a reopened book never refetches and
 * simultaneous readers reuse one request.
 */
const pageCache = new Map<string, PageContent[]>();
const fullTotals = new Map<string, number>();
const failedIds = new Set<string>();
const inflight = new Map<string, Promise<void>>();

const PAGES_EVENT = 'bibliotheca:gutenberg-pages';

function loadingPages(): PageContent[] {
  return [
    {
      chapterHeading: 'Loading',
      paragraphs: [
        'Fetching the unabridged public-domain text from Project Gutenberg…',
      ],
      pageNumber: 1,
      totalPages: 1,
    },
  ];
}

function failurePages(book: BookItem): PageContent[] {
  return [
    {
      chapterHeading: 'Full text unavailable',
      paragraphs: [
        `The complete text of “${book.title}” could not be fetched right now.`,
        book.gutenbergId
          ? `It remains freely and permanently readable at gutenberg.org/ebooks/${book.gutenbergId}.`
          : 'Please try again a moment later.',
      ],
      pageNumber: 1,
      totalPages: 1,
    },
  ];
}

/**
 * Resolves the pages a reader should display.
 *
 * For Project Gutenberg volumes (book.gutenbergId) the reader always shows
 * the REAL unabridged text: fetched once, paginated book-like, cached per
 * book. While it loads the pages honestly say so; if the fetch fails they
 * point at the permanent Gutenberg copy — generated filler is never shown
 * for a real book. Non-Gutenberg volumes keep the generated archival pages
 * (their full text is not in the public domain).
 */
/** Idle scheduler with setTimeout fallback — keeps huge volumes off the main thread. */
function schedule(fn: () => void) {
  const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number })
    .requestIdleCallback;
  if (ric) ric(fn, { timeout: 200 });
  else setTimeout(fn, 16);
}

/**
 * Fetches and paginates one volume into the shared page cache. Shared by the
 * reader (on mount) and by prefetching (hover / carousel focus) so a click
 * almost never waits on the multi-second Gutenberg download.
 *
 * Pagination is incremental: the first spreads land in the cache immediately
 * so the reader is usable at once, and the remaining ~7,000-page volumes are
 * paginated in idle chunks so the main thread never blocks.
 */
function loadBookText(book: BookItem): Promise<void> | null {
  if (!book.gutenbergId) return null;
  const bid = book.id;
  if (pageCache.has(bid) || inflight.has(bid) || failedIds.has(bid)) return null;

  const announce = (ok: boolean) => {
    window.dispatchEvent(new CustomEvent(PAGES_EVENT, { detail: { id: bid, ok } }));
  };

  const load = (async () => {
    const text = await fetchGutenbergText(book.gutenbergId!);
    if (!text) {
      failedIds.add(bid);
      announce(false);
      return;
    }

    // Compute pages once, then publish them in idle batches so the reader
    // opens immediately with the first spreads instead of committing all pages
    // into React state at once.
    const all = paginateBookText(text);
    if (all.length === 0) {
      failedIds.add(bid);
      announce(false);
      return;
    }

    const FIRST = 24;
    fullTotals.set(bid, all.length);
    pageCache.set(bid, all.slice(0, FIRST));
    announce(true); // reader opens now with the first spreads

    let i = FIRST;
    const step = () => {
      if (failedIds.has(bid)) return;
      i = Math.min(all.length, i + 256);
      pageCache.set(bid, all.slice(0, i));
      announce(true);
      if (i < all.length) schedule(step);
    };
    if (i < all.length) schedule(step);
  })()
    .catch(() => {
      failedIds.add(bid);
      announce(false);
    })
    .finally(() => {
      inflight.delete(bid);
    });

  inflight.set(bid, load);
  return load;
}

/** Starts loading a volume's full text before it is opened. */
export function prefetchBookPages(book: BookItem | null | undefined): void {
  if (!book) return;
  void loadBookText(book);
}

export function useGutenbergPages(book: BookItem | null): {
  pages: PageContent[];
  realPending: boolean;
  isPaginating: boolean;
} {
  const [realPages, setRealPages] = useState<Record<string, PageContent[]>>({});
  const [failed, setFailed] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!book) return;
    void loadBookText(book);
  }, [book]);

  // Readers that arrive while another instance holds the request subscribe
  // to the cache event instead of polling.
  useEffect(() => {
    if (!book) return;
    const onPagesEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ id: string; ok: boolean }>).detail;
      if (detail.id !== book.id) return;
      if (detail.ok) {
        const pages = pageCache.get(book.id);
        if (pages) setRealPages((cur) => ({ ...cur, [book.id]: pages }));
      } else {
        setFailed((cur) => (cur[book.id] ? cur : { ...cur, [book.id]: true }));
      }
    };
    window.addEventListener(PAGES_EVENT, onPagesEvent);
    return () => window.removeEventListener(PAGES_EVENT, onPagesEvent);
  }, [book]);

  const pages = useMemo(() => {
    if (!book) return [];
    if (!book.gutenbergId) return generateReadableBookPages(book);
    const real = pageCache.get(book.id) ?? realPages[book.id];
    if (real) return real;
    if (failed[book.id] || failedIds.has(book.id)) return failurePages(book);
    return loadingPages();
  }, [book, realPages, failed]);

  const cached = book ? pageCache.get(book.id) : undefined;
  const fullTotal = book ? (fullTotals.get(book.id) ?? 0) : 0;
  const realPending = Boolean(book && book.gutenbergId && !cached && !failed[book.id] && !failedIds.has(book.id));
  const isPaginating = Boolean(book && book.gutenbergId && cached && fullTotal > cached.length && !failed[book.id] && !failedIds.has(book.id));

  return { pages, realPending, isPaginating };
}
