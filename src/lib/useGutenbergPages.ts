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
/**
 * Fetches and paginates one volume into the shared page cache. Shared by the
 * reader (on mount) and by prefetching (hover / carousel focus) so a click
 * almost never waits on the multi-second Gutenberg download.
 */
function loadBookText(book: BookItem): Promise<void> | null {
  if (!book.gutenbergId) return null;
  const bid = book.id;
  if (pageCache.has(bid) || inflight.has(bid) || failedIds.has(bid)) return null;

  const announce = (ok: boolean) => {
    window.dispatchEvent(new CustomEvent(PAGES_EVENT, { detail: { id: bid, ok } }));
  };

  const load = fetchGutenbergText(book.gutenbergId)
    .then((text) => {
      const pages = text ? paginateBookText(text) : [];
      if (pages.length > 0) {
        pageCache.set(bid, pages);
        announce(true);
      } else {
        failedIds.add(bid);
        announce(false);
      }
    })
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
        if (pages) setRealPages((cur) => (cur[book.id] ? cur : { ...cur, [book.id]: pages }));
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

  const realPending = Boolean(book && book.gutenbergId && !pageCache.has(book.id) && !failed[book.id] && !failedIds.has(book.id));

  return { pages, realPending };
}
