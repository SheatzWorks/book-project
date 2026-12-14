'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { StorefrontHero } from '@/components/books/StorefrontHero';
import { REAL_CURATED_BOOKS } from '@/data/featuredBooks';
import { BookItem } from '@/types/book';
import { searchOpenLibrary, fetchBooksBySubject } from '@/lib/openLibrary';
import { fetchCanonBooks } from '@/lib/gutenberg';
import { prefetchBookPages } from '@/lib/useGutenbergPages';
import { proceduralCover } from '@/lib/uniqueCover';
import { InstantSampleReader } from '@/components/books/InstantSampleReader';
import { PdfDocumentReader } from '@/components/books/PdfDocumentReader';
import { ArchivalFlourish } from '@/components/books/ArchivalFlourish';
import { PersonalBookshelfDrawer } from '@/components/books/PersonalBookshelfDrawer';
import dynamic from 'next/dynamic';
import { subjectFor } from '@/lib/categories';
import {
  BookOpen,
  Search,
  CheckCircle2,
  X,
  ArrowUp,
  RotateCcw,
  Compass,
  Library,
  Sparkles,
  BookMarked,
  FileText,
  Bookmark,
  Star,
} from 'lucide-react';

// Heavy below-the-fold sections are split into their own chunks and fetched
// after first paint — three.js stays inline for the hero, the GSAP shelf no
// longer blocks the initial paint.
const GSAPReadingExperience = dynamic(() =>
  import('@/components/books/GSAPReadingExperience').then((m) => ({
    default: m.GSAPReadingExperience,
  }))
);

/**
 * Identity of a volume in the catalog. Curated picks and the Gutenberg canon
 * both carry the same public-domain works, so keying the merge on the ebook id
 * (not just the storefront id) keeps one card per work instead of listing
 * "Pride and Prejudice" twice under two different author formats.
 */
function bookKey(book: BookItem): string {
  return book.gutenbergId ? `gutenberg:${book.gutenbergId}` : `book:${book.id}`;
}

/** Appends only volumes the shelf doesn't already hold. */
function mergeUnique(prev: BookItem[], incoming: BookItem[]): BookItem[] {
  const seen = new Set(prev.map(bookKey));
  const merged = [...prev];
  for (const book of incoming) {
    const key = bookKey(book);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(book);
  }
  return merged;
}

/** Loading placeholder matching the shelf card layout — shown while a
 * search or category fetch is in flight so the grid never feels stuck. */
function BookCardSkeleton() {
  return (
    <div className="p-1 rounded-2xl bg-neutral-900/60 border border-neutral-800/80 shadow-xl" aria-hidden="true">
      <div className="h-full p-5 rounded-[calc(1rem-0.125rem)] bg-[#fffdf7]">
        <div className="flex gap-4">
          <div className="w-24 h-36 shrink-0 rounded-lg skeleton-shimmer" />
          <div className="flex-1 min-w-0 space-y-2.5 py-1">
            <div className="h-2.5 w-16 rounded-full skeleton-shimmer" />
            <div className="h-4 w-3/4 rounded skeleton-shimmer" />
            <div className="h-3 w-1/2 rounded skeleton-shimmer" />
            <div className="h-3 w-2/3 rounded skeleton-shimmer" />
            <div className="h-5 w-24 rounded-full skeleton-shimmer" />
          </div>
        </div>
        <div className="mt-5 pt-3.5 border-t border-neutral-800/80 flex gap-2">
          <div className="h-7 flex-1 rounded-xl skeleton-shimmer" />
          <div className="h-7 flex-1 rounded-xl skeleton-shimmer" />
        </div>
      </div>
    </div>
  );
}

export default function HomePage() {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [sampleBook, setSampleBook] = useState<BookItem | null>(null);
  const [isSampleOpen, setIsSampleOpen] = useState(false);
  const [pdfBook, setPdfBook] = useState<BookItem | null>(null);
  const [isPdfOpen, setIsPdfOpen] = useState(false);
  const [isBookshelfOpen, setIsBookshelfOpen] = useState(false);
  const [bookshelf, setBookshelf] = useState<BookItem[]>([]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [books, setBooks] = useState<BookItem[]>(REAL_CURATED_BOOKS);
  const [isSearching, setIsSearching] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  // Infinite scroll: false once the active catalog is exhausted.
  const [hasMore, setHasMore] = useState(true);
  const [sentinelVisible, setSentinelVisible] = useState(false);
  const sentinelObserverRef = useRef<IntersectionObserver | null>(null);
  // Guards against two intersections firing before `isLoadingMore` re-renders.
  const loadingMoreRef = useRef(false);
  // Size of the open-source (Project Gutenberg) library, learned from /api/canon.
  const [canonTotal, setCanonTotal] = useState(0);
  const searchTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const toastTimerRef = useRef<NodeJS.Timeout | null>(null);
  const showToast = (message: string, ms = 3000) => {
    setToastMessage(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(null), ms);
  };
  // "Read 3D" requests: book to surface in the hero carousel + nonce so
  // requesting the same book twice still triggers a fresh selection.
  const [openBookRequest, setOpenBookRequest] = useState<{
    book: BookItem;
    nonce: number;
  } | null>(null);
  const scrollBarRef = useRef<HTMLDivElement>(null);


  // Load user's saved bookshelf on mount (deferred one tick so the effect
  // body never sets state synchronously — also keeps hydration clean).
  useEffect(() => {
    const t = setTimeout(() => {
      if (typeof window === 'undefined') return;
      try {
        const stored = localStorage.getItem('bibliotheca_my_bookshelf');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) setBookshelf(parsed.filter((b) => b && typeof b.id === 'string' && typeof b.title === 'string'));
        }
      } catch (err) {
        console.error('Failed to load bookshelf from storage:', err);
      }
    }, 0);
    return () => clearTimeout(t);
  }, []);

  // Scroll progress hairline: writes the transform directly (no state churn),
  // coalesced to one write per animation frame.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const el = scrollBarRef.current;
      if (!el) return;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const progress = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      el.style.transform = `scaleX(${progress})`;
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  // Live Open Library search and category updates.
  // The body runs one tick later so the effect never sets state
  // synchronously; cleanup cancels both the deferred run and any debounce.
  useEffect(() => {
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    let isCancelled = false;

    const run = () => {
      setPage(1);
      setHasMore(true);

      if (searchQuery.trim() !== '') {
        setIsSearching(true);
        searchTimeoutRef.current = setTimeout(async () => {
          try {
            const results = await searchOpenLibrary(searchQuery, 24, 1);
            if (results.length > 0) {
              setBooks(results);
            } else {
              // Open Library came up empty — search the open-source canon,
              // whose volumes are all full-text readable.
              const canon = await fetchCanonBooks({ q: searchQuery, page: 1, limit: 24 });
              setBooks(canon.books);
            }
          } catch (err) {
            console.error('Search failed:', err);
          } finally {
            if (!isCancelled) setIsSearching(false);
          }
        }, 350);
      } else if (selectedCategory === 'All') {
        // Curated highlights render instantly, then the home screen fills
        // straight from the 1,600+ volume open library — every one of those
        // is fully readable.
        setBooks(REAL_CURATED_BOOKS);
        setIsSearching(false);
        fetchCanonBooks({ page: 1, limit: 48 })
          .then((res) => {
            if (isCancelled || res.books.length === 0) return;
            setCanonTotal(res.total);
            setBooks((prev) => mergeUnique(prev, res.books));
          })
          .catch(() => undefined);
      } else if (selectedCategory === 'Public Domain') {
        setIsSearching(true);
        fetchCanonBooks({ page: 1, limit: 24 })
          .then((res) => {
            if (isCancelled) return;
            setCanonTotal(res.total);
            setBooks(res.books.length > 0 ? res.books : REAL_CURATED_BOOKS);
          })
          .catch(() => {
            if (isCancelled) return;
            setBooks(REAL_CURATED_BOOKS);
          })
          .finally(() => {
            if (!isCancelled) setIsSearching(false);
          });
      } else {
        setIsSearching(true);
        const subject = subjectFor(selectedCategory);
        fetchBooksBySubject(subject, 24, 0)
          .then((fetched) => {
            if (isCancelled) return;
            if (fetched && fetched.length > 0) {
              setBooks(fetched);
            } else {
              const filtered = REAL_CURATED_BOOKS.filter(
                (b) => b.genre.toLowerCase() === selectedCategory.toLowerCase()
              );
              setBooks(filtered.length > 0 ? filtered : REAL_CURATED_BOOKS);
            }
          })
          .finally(() => {
            if (!isCancelled) setIsSearching(false);
          });
      }
    };

    const timer = setTimeout(run, 0);
    return () => {
      isCancelled = true;
      clearTimeout(timer);
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    };
  }, [searchQuery, selectedCategory]);

  // Infinite pagination: pulls the next page of the active catalog. Called by
  // the scroll sentinel below the grid — there is no "load more" button, the
  // list simply keeps filling while there is more to fetch.
  const handleLoadMore = useCallback(async () => {
    if (loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setIsLoadingMore(true);
    const nextPage = page + 1;
    try {
      if (searchQuery.trim() !== '') {
        const moreResults = await searchOpenLibrary(searchQuery, 24, nextPage);
        if (moreResults.length > 0) {
          setBooks((prev) => mergeUnique(prev, moreResults));
          setPage(nextPage);
        } else {
          setHasMore(false);
        }
      } else if (selectedCategory === 'All' || selectedCategory === 'Public Domain') {
        // Page deeper into the open-source Project Gutenberg library —
        // every volume here is full-text readable.
        const res = await fetchCanonBooks({ page: nextPage, limit: 24 });
        if (res.books.length > 0) {
          setCanonTotal(res.total);
          setBooks((prev) => mergeUnique(prev, res.books));
          setPage(nextPage);
          if (nextPage * 24 >= res.total) setHasMore(false);
        } else {
          setHasMore(false);
        }
      } else {
        const subject = subjectFor(selectedCategory);
        const offset = (nextPage - 1) * 24;
        const fetched = await fetchBooksBySubject(subject, 24, offset);
        if (fetched.length > 0) {
          setBooks((prev) => mergeUnique(prev, fetched));
          setPage(nextPage);
        } else {
          setHasMore(false);
        }
      }
    } catch (err) {
      // A failed page stops the auto-loader rather than retrying in a hot loop;
      // changing the search or category starts it again.
      console.error('Failed to load more books:', err);
      setHasMore(false);
    } finally {
      loadingMoreRef.current = false;
      setIsLoadingMore(false);
    }
  }, [page, searchQuery, selectedCategory]);

  // The trigger reads the newest handler through a ref so the effect below does
  // not need to depend on a function that is recreated every render.
  const loadMoreRef = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    loadMoreRef.current = handleLoadMore;
  }, [handleLoadMore]);

  useEffect(() => {
    if (!sentinelVisible || !hasMore || isSearching || isLoadingMore) return;
    void loadMoreRef.current();
  }, [sentinelVisible, hasMore, isSearching, isLoadingMore]);

  // Re-attached whenever the sentinel mounts (it unmounts while a search is in
  // flight), so the observer always watches a live node.
  const attachSentinel = useCallback((node: HTMLDivElement | null) => {
    sentinelObserverRef.current?.disconnect();
    sentinelObserverRef.current = null;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => setSentinelVisible(entry.isIntersecting),
      // Pre-load well before the sentinel reaches the viewport so the grid
      // never shows a gap at the bottom edge.
      { rootMargin: '900px 0px' }
    );
    observer.observe(node);
    sentinelObserverRef.current = observer;
  }, []);

  // Opening a volume is gated on its full text (~1MB from Gutenberg), so warm
  // it as soon as the reader hovers the card or tabs to its buttons.
  const prefetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handlePrefetchBook = (book: BookItem) => {
    if (prefetchTimerRef.current) clearTimeout(prefetchTimerRef.current);
    prefetchTimerRef.current = setTimeout(() => prefetchBookPages(book), 180);
  };

  const handleOpenSample = (book: BookItem) => {
    setSampleBook(book);
    setIsSampleOpen(true);
  };

  const handleOpenPdf = (book: BookItem) => {
    setIsSampleOpen(false);
    setPdfBook(book);
    setIsPdfOpen(true);
  };

  const handleOpen3DVolume = useCallback((book: BookItem, page?: number) => {
    setIsPdfOpen(false);
    setIsSampleOpen(false);
    // Ask the hero carousel to surface (and select) this volume. The nonce is
    // monotonic (not a timestamp) so two requests in the same millisecond are
    // still distinct — otherwise the second click would be treated as already
    // handled and the first book would stay on the stand.
    setOpenBookRequest((prev) => ({ book, nonce: (prev?.nonce ?? 0) + 1, page }));
    // The stage scrolls itself into view (see BookCarouselCanvas) and restores
    // the catalog scroll position on close — no forced jump to the page top.
  }, []);

  // Deep link: /?book=pg-1342 (or a curated id such as ol-dune) opens that
  // volume straight in the reader. Runs once; later renders are ignored.
  const deepLinkHandledRef = useRef(false);
  useEffect(() => {
    if (deepLinkHandledRef.current) return;
    deepLinkHandledRef.current = true;
    const id = new URLSearchParams(window.location.search).get('book');
    if (!id) return;

    let cancelled = false;
    // A shared link can name the page to land on (1-based in the URL).
    const pageParam = Number(new URLSearchParams(window.location.search).get('page'));
    const targetPage =
      Number.isFinite(pageParam) && pageParam > 1 ? Math.floor(pageParam) - 1 : undefined;
    const open = (book: BookItem) => {
      if (cancelled) return;
      handleOpen3DVolume(book, targetPage);
      showToast(`Opening “${book.title}” from your link.`);
    };

    const local = REAL_CURATED_BOOKS.find(
      (b) =>
        b.id === id ||
        (b.gutenbergId ? `pg-${b.gutenbergId}` === id || String(b.gutenbergId) === id : false)
    );
    if (local) {
      // Deliberately no cleanup: React's StrictMode double-invokes this effect,
      // and cancelling the only scheduled open would make the link a no-op in
      // development. The handled-flag above already prevents re-entry.
      setTimeout(() => open(local), 200);
      return;
    }

    const numericId = /^pg-(\d+)$/.exec(id)?.[1] ?? (/^\d+$/.test(id) ? id : null);
    if (!numericId) return;
    fetch(`/api/canon?id=${numericId}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { books?: BookItem[] } | null) => {
        const book = data?.books?.[0];
        if (book) open(book);
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [handleOpen3DVolume]);

  const handleRemoveFromBookshelf = (id: string) => {
    const updated = bookshelf.filter((b) => b.id !== id);
    setBookshelf(updated);
    if (typeof window !== 'undefined') {
      localStorage.setItem('bibliotheca_my_bookshelf', JSON.stringify(updated));
    }
    showToast('Volume removed from your bookshelf.', 2500);
  };

  const handleAddedToLibrary = (book: BookItem) => {
    setBookshelf((prev) => {
      if (prev.some((b) => b.id === book.id)) return prev;
      const updated = [...prev, book];
      if (typeof window !== 'undefined') {
        localStorage.setItem('bibliotheca_my_bookshelf', JSON.stringify(updated));
      }
      return updated;
    });
    showToast(`"${book.title}" added to your personal bookshelf!`, 3500);
  };

  const handleRandomVolume = () => {
    const pool = books.length > 0 ? books : REAL_CURATED_BOOKS;
    if (pool.length === 0) return;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    handleOpenPdf(chosen);
    showToast(`Opening archival volume: "${chosen.title}" by ${chosen.author}`, 3500);
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedCategory('All');
  };

  // Release the observer when the catalog unmounts.
  useEffect(() => () => sentinelObserverRef.current?.disconnect(), []);

  const scrollToTop = () => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // A new search/filter renders a fresh shelf; drop any pending 3D request so
  // a previously requested volume doesn't stay pinned at the front of the stage.
  useEffect(() => {
    const raf = requestAnimationFrame(() => setOpenBookRequest(null));
    return () => cancelAnimationFrame(raf);
  }, [selectedCategory, searchQuery]);

  return (
    <main
      id="main-content"
      className="overflow-x-hidden w-full max-w-full min-h-[100dvh] bg-[#f7f2e7] text-neutral-200 selection:bg-amber-400 selection:text-neutral-950 font-sans"
    >
      {/* Reading progress hairline — driven imperatively (no re-renders) */}
      <div
        aria-hidden="true"
        className="fixed top-0 left-0 right-0 h-0.5 z-[60] bg-gradient-to-r from-amber-500 via-amber-300 to-amber-500 origin-left pointer-events-none"
        style={{ transform: 'scaleX(0)' }}
        ref={scrollBarRef}
      />

      {/* Toast Alert */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-6 right-6 z-50 flex items-center gap-3 px-5 py-3 rounded-xl editorial-glass text-[#2e261a] shadow-2xl anim-toast-in border border-neutral-800"
        >
          <CheckCircle2 className="w-5 h-5 text-amber-600" />
          <span className="text-sm font-medium">{toastMessage}</span>
        </div>
      )}

      {/* Floating Island Navigation */}
      <header className="fixed top-3 sm:top-5 left-0 right-0 z-50 px-3 sm:px-6 pointer-events-none">
        <div className="max-w-6xl mx-auto h-14 sm:h-16 px-4 sm:px-6 flex items-center justify-between gap-3 sm:gap-4 rounded-full border border-neutral-800/80 bg-[#faf5e9]/90 backdrop-blur-2xl shadow-2xl pointer-events-auto ring-1 ring-white/5">
          {/* Brand Mark */}
          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-gradient-to-tr from-amber-500 to-amber-300 flex items-center justify-center text-neutral-950 font-bold shadow-md shadow-amber-500/20">
              <Library className="w-4 h-4" />
            </div>
            <div className="flex items-baseline gap-1.5 sm:gap-2">
              <span className="font-serif font-semibold tracking-[0.14em] text-sm sm:text-base md:text-lg text-[#2e261a]">
                BIBLIOTHECA <span className="font-mono font-medium text-amber-600 text-[10px] sm:text-xs tracking-widest px-1.5 py-0.5 rounded-full bg-amber-400/10 border border-amber-400/20">3D</span>
              </span>
              <span className="text-[10px] text-neutral-500 font-mono hidden lg:inline tracking-widest uppercase">
                1000s of Books
              </span>
            </div>
          </div>

          {/* Search Input with Live Open Library Query */}
          <div className="flex-1 max-w-xs sm:max-w-sm md:max-w-md hidden sm:flex items-center relative">
            <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3.5 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search the catalog"
              placeholder="Search 1,000s of books (Dune, Orwell, Kafka, Tolstoy...)"
              className="w-full pl-9 pr-8 py-1.5 sm:py-2 rounded-full bg-neutral-900/90 border border-neutral-800 text-xs sm:text-sm text-neutral-200 placeholder-neutral-500 focus:outline-none focus:border-amber-400/60 focus:ring-1 focus:ring-amber-400/30 transition-all font-sans"
            />
            {isSearching && (
              <div className="absolute right-8 w-2 h-2 rounded-full bg-amber-400 animate-ping" />
            )}
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 p-1 rounded-full text-neutral-400 hover:text-[#7a4a10] hover:bg-neutral-800 transition-colors cursor-pointer"
                title="Clear search"
                aria-label="Clear search"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Quick Actions: My Bookshelf & Random Archival Volume */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {/* My Bookshelf Drawer Trigger */}
            <button
              onClick={() => setIsBookshelfOpen(true)}
              className="group inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-neutral-900 hover:bg-neutral-800 active:scale-95 text-neutral-300 hover:text-[#7a4a10] border border-neutral-700/80 text-xs font-mono transition-all cursor-pointer shadow-sm"
              title="View your acquired personal library"
            >
              <Bookmark className="w-3.5 h-3.5 text-amber-600" />
              <span className="hidden md:inline">My Bookshelf</span>
              {bookshelf.length > 0 && (
                <span className="w-4 h-4 rounded-full bg-amber-400 text-neutral-950 font-bold text-[10px] flex items-center justify-center">
                  {bookshelf.length}
                </span>
              )}
            </button>

            {/* Random Volume Button */}
            <button
              onClick={handleRandomVolume}
              className="group inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-amber-400/15 hover:bg-amber-400/25 active:scale-95 text-amber-700 font-medium transition-all border border-amber-400/30 cursor-pointer text-xs"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-600" />
              <span className="hidden sm:inline">Random</span>
            </button>
          </div>
        </div>
      </header>

      {/* 1. HERO SHOWCASE: Unobstructed 3D BookShowcaseCarousel */}
      <div className="pt-8 sm:pt-10">
        <StorefrontHero
          books={books}
          selectedCategory={selectedCategory}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          openBookRequest={openBookRequest}
        />
      </div>

      {/* Literary Laurels Infinite Marquee — two identical copies so the -50%
          keyframe loops seamlessly */}
      <div className="w-full py-6 border-y border-neutral-800/80 bg-[#f1e9d5] overflow-hidden">
        <div className="animate-marquee whitespace-nowrap flex text-xs font-mono uppercase tracking-[0.25em] text-neutral-400">
          {[0, 1].map((copy) => (
            <div
              key={copy}
              aria-hidden={copy === 1}
              className="flex items-center gap-12 pr-12 shrink-0"
            >
              <span className="flex items-center gap-2.5">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                1,000s of Authentic Editions &bull; Every One Full Text
              </span>
              <span className="flex items-center gap-2.5">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                Collector Clothbound &amp; Hardcover Volumes
              </span>
              <span className="flex items-center gap-2.5">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                Nobel Prize &amp; Pulitzer Laureates
              </span>
              <span className="flex items-center gap-2.5">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                Open Library Global Public Record
              </span>
              <span className="flex items-center gap-2.5">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                High-Resolution Archival Scans
              </span>
              <span className="flex items-center gap-2.5">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                Instant Interactive 3D Simulation
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* 2. CURATED CATALOG & BROWSE */}
      <section id="catalog-section" className="max-w-7xl mx-auto px-4 sm:px-6 py-20 md:py-32">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
          <div>
            <div className="mb-3">
              <ArchivalFlourish label="OPEN ARCHIVE CANON • 1000s OF VOLUMES" />
            </div>
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-serif font-normal tracking-tight text-[#2e261a]">
              Real Books, Free to Read
            </h2>
            <p className="text-sm text-neutral-400 mt-2 max-w-xl leading-relaxed font-sans font-normal">
              Full, unabridged public-domain texts &mdash; open any volume in our interactive WebGL 3D book engine or the high-resolution archival reader. No paywalls, no accounts.
            </p>
          </div>

        </div>

        {/* Dynamic Search Feedback & Active Query Indicator */}
        {searchQuery && (
          <div className="mb-6 p-4 rounded-2xl editorial-glass-subtle flex items-center justify-between gap-4 border border-neutral-800">
            <div className="flex items-center gap-2 text-xs text-neutral-300">
              <span className="text-neutral-500 font-mono">Open Library Query:</span>
              <span className="px-2.5 py-1 rounded-lg bg-amber-400/20 text-amber-700 font-semibold font-mono text-xs">
                &ldquo;{searchQuery}&rdquo;
              </span>
              <span className="text-neutral-500">•</span>
              <span className="text-amber-600 font-semibold">{books.length} volumes found</span>
            </div>
            <button
              onClick={handleResetFilters}
              className="text-xs text-neutral-400 hover:text-amber-700 transition-colors flex items-center gap-1 cursor-pointer font-mono"
            >
              <X className="w-3.5 h-3.5" />
              Reset all
            </button>
          </div>
        )}

        {/* Empty State vs Book Shelf Cards */}
        {books.length === 0 ? (
          <div className="p-12 sm:p-16 rounded-3xl editorial-glass border border-dashed border-neutral-800 text-center max-w-xl mx-auto space-y-4 my-8">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-600 flex items-center justify-center mx-auto">
              <Compass className="w-6 h-6" />
            </div>
            <h3 className="text-xl font-serif text-[#2e261a]">
              No matching volumes located in archive
            </h3>
            <p className="text-xs text-neutral-400 leading-relaxed">
              We couldn&apos;t find any records matching &ldquo;{searchQuery}&rdquo;. Try another search term or browse our primary curated canon.
            </p>
            <button
              onClick={handleResetFilters}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-neutral-950 text-xs font-bold transition-all cursor-pointer shadow-md"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Search &amp; View All Books
            </button>
          </div>
        ) : (
          <>
            {/* Shelf Cards with Clean Archival Presentation */}
            <div
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6"
              aria-busy={isSearching || isLoadingMore}
            >
              {isSearching
                ? Array.from({ length: 6 }).map((_, i) => <BookCardSkeleton key={`sk-${i}`} />)
                : books.map((book, cardIndex) => (
                <div
                  key={book.id}
                  data-book-id={book.id}
                  onPointerEnter={() => handlePrefetchBook(book)}
                  onFocus={() => handlePrefetchBook(book)}
                  className="shelf-book-card group relative p-1 rounded-2xl bg-neutral-900/60 border border-neutral-800/80 hover:border-amber-400/40 transition-all duration-300 shadow-xl"
                  style={{ '--card-index': Math.min(cardIndex, 15) } as React.CSSProperties}
                >
                  <article className="h-full flex flex-col justify-between p-5 rounded-[calc(1rem-0.125rem)] bg-[#fffdf7]">
                    <div>
                      <div className="flex gap-4">
                        {/* Book Thumbnail Cover */}
                        <div
                          onClick={() => handleOpenSample(book)}
                          className="relative w-24 h-36 shrink-0 rounded-lg overflow-hidden shadow-lg group-hover:scale-105 transition-transform duration-300 cursor-pointer bg-[#ece3cd] border border-neutral-800"
                        >
                          <img
                            src={book.coverUrl}
                            alt={`Cover of ${book.title} by ${book.author}`}
                            className="w-full h-full object-cover"
                            loading="lazy"
                            decoding="async"
                            onError={(e) => {
                              const img = e.currentTarget;
                              if (img.dataset.coverFallback === '1') {
                                img.style.display = 'none';
                                return;
                              }
                              img.dataset.coverFallback = '1';
                              img.src = proceduralCover(book.title, book.author, book.genre, book.id);
                            }}
                          />
                          {/* Spine shading */}
                          <div className="absolute inset-y-0 left-0 w-1.5 bg-gradient-to-r from-black/60 via-white/10 to-transparent pointer-events-none" />
                        </div>

                        {/* Information */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1 mb-1">
                            <span className="text-[10px] font-medium text-amber-700 tracking-wider uppercase font-mono">
                              {book.genre}
                            </span>
                            {book.rating > 0 && (
                              <div className="flex items-center gap-1 text-[11px] font-mono text-amber-600 font-semibold">
                                <Star className="w-3 h-3 fill-amber-500 text-amber-600" />
                                <span>{book.rating.toFixed(1)}</span>
                              </div>
                            )}
                          </div>

                          <h3 className="font-serif font-normal text-[#2e261a] text-lg leading-snug line-clamp-1 group-hover:text-amber-200 transition-colors">
                            {book.title}
                          </h3>
                          <p className="text-xs text-neutral-400 mt-0.5 font-normal">
                            by {book.author}
                          </p>

                          {/* Publisher & Pages */}
                          <div className="mt-2 text-[11px] text-neutral-500 font-mono space-y-0.5">
                            <div className="truncate">{book.publisher || 'Open Library Press'}</div>
                            <div className="text-neutral-400">
                              {book.pages
                                ? `${book.pages} pages`
                                : book.gutenbergId
                                ? 'Full Text Edition'
                                : 'Archival Edition'}
                            </div>
                          </div>

                          {/* Readability status */}
                          <div className="mt-2.5">
                            <span
                              className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                                book.gutenbergId
                                  ? 'bg-amber-500/10 text-amber-700 border-amber-400/30'
                                  : 'bg-neutral-800/60 text-neutral-400 border-neutral-700/60'
                              }`}
                            >
                              {book.gutenbergId ? 'Full Text • Free' : 'Excerpt • Archive'}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Actions: dual reading formats */}
                    <div className="mt-5 pt-3.5 border-t border-neutral-800/80">
                      {/* Reading formats */}
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleOpen3DVolume(book)}
                          className="group/btn flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl bg-neutral-900 hover:bg-neutral-800 active:scale-95 text-neutral-200 text-xs font-medium transition-all cursor-pointer border border-neutral-800"
                          title="Read in interactive 3D physical book"
                        >
                          <BookOpen className="w-3 h-3 text-amber-600" />
                          <span>Read 3D</span>
                        </button>
                        <button
                          onClick={() => handleOpenPdf(book)}
                          className="group/btn flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl bg-neutral-900 hover:bg-neutral-800 active:scale-95 text-neutral-300 text-xs font-medium transition-all cursor-pointer border border-neutral-800"
                          title="Read in PDF document format"
                        >
                          <FileText className="w-3 h-3 text-red-600" />
                          <span>Read PDF</span>
                        </button>
                      </div>
                    </div>
                  </article>
                </div>
              ))}
            </div>

            {/* Tail skeletons while the next catalog page is fetching */}
            {isLoadingMore && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 mt-6">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <BookCardSkeleton key={`sk-more-${i}`} />
                  ))}
                </div>
                <p className="mt-6 text-center text-xs font-mono text-neutral-500 flex items-center justify-center gap-2">
                  <span className="w-3 h-3 border-2 border-amber-600 border-t-transparent rounded-full animate-spin" />
                  Loading more volumes from the open library…
                </p>
              </>
            )}

            {/* Infinite scroll: the next page is fetched automatically as this
                sentinel nears the viewport, so the catalog never needs a button. */}
            <div className="mt-14 text-center space-y-3">
              <div className="text-xs font-mono text-neutral-500">
                Displaying {books.length} volumes
                {canonTotal > 0
                  ? ` of ${canonTotal.toLocaleString()} in the open library`
                  : ' from the global archive'}
              </div>
              {hasMore ? (
                <div ref={attachSentinel} aria-hidden="true" className="h-px w-full" />
              ) : (
                <p className="text-[11px] font-mono text-neutral-500">
                  End of the open library — every volume is loaded.
                </p>
              )}
            </div>
          </>
        )}
      </section>

      {/* 3. PHYSICAL ARCHIVE & TYPOGRAPHIC EXCELLENCE BENTO */}
      <section className="border-t border-neutral-800/80 bg-[#f3ecda] py-24 md:py-36">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="mb-12 max-w-3xl">
            <span className="text-xs font-mono text-amber-600 tracking-wider uppercase mb-2 block">
              Digital Preservation Craft
            </span>
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-serif font-normal tracking-tight text-[#2e261a]">
              The Craft of Physical Books in Digital Form
            </h2>
            <p className="text-sm text-neutral-400 mt-2.5 max-w-xl leading-relaxed">
              Every detail is calibrated to convey the tangible weight, cloth weave, and unhurried quiet of a reading room.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
            {/* Card 1: 3D Hardcover Physics */}
            <div className="md:col-span-8 p-6 sm:p-8 rounded-3xl bg-[#fffdf7] border border-neutral-800/80 shadow-2xl flex flex-col justify-between">
              <div>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-700 border border-amber-500/25 mb-4">
                  <BookMarked className="w-3.5 h-3.5 text-amber-600" />
                  WebGL Physics &amp; Texture Engine
                </div>
                <h3 className="text-2xl sm:text-3xl font-serif font-normal text-[#2e261a] tracking-tight leading-tight">
                  Beveled cloth boards, textured spines &amp; paper edges
                </h3>
                <p className="text-neutral-400 text-sm mt-3 max-w-xl leading-relaxed">
                  Unlike flat digital carousels, our renderer computes actual physical geometries: rounded cylinder spines, foil embossing, cloth micro-roughness, and thousands of paper edge striations that respond dynamically to lighting.
                </p>
              </div>

              <div className="mt-8 pt-6 border-t border-neutral-800/80 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs font-mono">
                <div className="p-3 rounded-xl bg-[#f6efdd] border border-neutral-800">
                  <span className="text-amber-600 block text-[10px]">CYLINDER GEOMETRY</span>
                  <span className="text-neutral-200 mt-1 block">Curved Book Spines</span>
                </div>
                <div className="p-3 rounded-xl bg-[#f6efdd] border border-neutral-800">
                  <span className="text-amber-600 block text-[10px]">PROCEDURAL CANVASES</span>
                  <span className="text-neutral-200 mt-1 block">Foil Stamping</span>
                </div>
                <div className="p-3 rounded-xl bg-[#f6efdd] border border-neutral-800">
                  <span className="text-amber-600 block text-[10px]">SPRING DYNAMICS</span>
                  <span className="text-neutral-200 mt-1 block">Fluid Coverflow</span>
                </div>
              </div>
            </div>

            {/* Card 2: Open Library Global Public Access */}
            <div className="md:col-span-4 p-6 sm:p-8 rounded-3xl bg-[#fffdf7] border border-neutral-800/80 shadow-xl flex flex-col justify-between">
              <div>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-700 border border-amber-500/25 mb-4">
                  <Library className="w-3.5 h-3.5 text-amber-600" />
                  Universal Access
                </div>
                <h3 className="font-serif font-normal text-[#2e261a] text-xl">
                  Open Library Digital Repository
                </h3>
                <p className="text-xs text-neutral-400 mt-3 leading-relaxed">
                  Direct connection with the global public registry of literature, providing verified archival covers, original edition dates, and thousands of real books for study and reading.
                </p>
              </div>

              <div className="mt-6 pt-4 border-t border-neutral-800/80 text-[11px] font-mono text-neutral-500">
                Millions of titles freely cataloged for humankind.
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4. GSAP READING EXPERIENCE */}
      <GSAPReadingExperience
        books={books}
        onOpenSample={handleOpenSample}
      />

      {/* 6. LITERARY INVITATION SECTION */}
      <section className="py-24 md:py-36 px-4 sm:px-6 bg-[#efe6cf] border-b border-neutral-800/80 relative overflow-hidden">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[250px] bg-amber-500/5 blur-[160px] pointer-events-none rounded-full" />
        <div className="max-w-3xl mx-auto text-center space-y-6 relative z-10">
          <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-mono uppercase tracking-widest bg-amber-500/10 text-amber-700 border border-amber-500/25">
            <Sparkles className="w-3.5 h-3.5 text-amber-600" />
            Human Cultural Heritage
          </span>
          <h2 className="text-3xl sm:text-5xl font-serif font-normal text-[#2e261a] tracking-tight leading-tight text-balance">
            Explore 1,000s of humanity&apos;s greatest stories.
          </h2>
          <p className="text-neutral-400 text-sm sm:text-base max-w-lg mx-auto leading-relaxed">
            From the desert sands of Arrakis to Victorian London and philosophical treatises, acquire and read real books in 3D.
          </p>

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              onClick={() => handleOpenSample(books[0] || REAL_CURATED_BOOKS[0])}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3 rounded-full bg-amber-400 hover:bg-amber-300 active:scale-95 text-neutral-950 font-bold text-sm shadow-xl shadow-amber-500/15 transition-all cursor-pointer"
            >
              <BookOpen className="w-4 h-4 fill-neutral-950" />
              <span>Read Featured Volume</span>
            </button>
            <button
              onClick={handleRandomVolume}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-neutral-900 hover:bg-neutral-800 text-neutral-200 font-semibold text-sm transition-all cursor-pointer border border-neutral-700/60"
            >
              <Sparkles className="w-4 h-4 text-amber-600" />
              <span>Random Archival Book</span>
            </button>
          </div>
        </div>
      </section>

      {/* Editorial Footer */}
      <footer className="py-14 border-t border-neutral-800/80 bg-[#f4edda] text-neutral-400 text-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8 pb-10 border-b border-neutral-800/60">
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-amber-400 flex items-center justify-center text-neutral-950 font-bold">
                  <Library className="w-3.5 h-3.5" />
                </div>
                <span className="font-serif font-bold text-sm text-[#2e261a]">
                  BIBLIOTHECA 3D
                </span>
              </div>
              <p className="text-neutral-500 text-xs leading-relaxed max-w-xs font-sans">
                Interactive three-dimensional book archive honoring historical bindings, physical paper textures, and open library preservation.
              </p>
            </div>

            <div>
              <h4 className="font-mono text-[11px] uppercase tracking-wider text-neutral-300 mb-3 font-semibold">
                Archival Genres
              </h4>
              <ul className="space-y-2 text-neutral-400">
                <li>Science Fiction</li>
                <li>Classic Literature</li>
                <li>Philosophy &amp; Ethics</li>
                <li>Mystery &amp; Detective</li>
              </ul>
            </div>

            <div>
              <h4 className="font-mono text-[11px] uppercase tracking-wider text-neutral-300 mb-3 font-semibold">
                Open Library Sources
              </h4>
              <ul className="space-y-2 text-neutral-400">
                <li className="hover:text-neutral-300 transition-colors cursor-pointer">Internet Archive Texts</li>
                <li className="hover:text-neutral-300 transition-colors cursor-pointer">Project Gutenberg Editions</li>
                <li className="hover:text-neutral-300 transition-colors cursor-pointer">Library of Congress Records</li>
                <li className="hover:text-neutral-300 transition-colors cursor-pointer">Bookshop.org Independent Booksellers</li>
              </ul>
            </div>

            <div>
              <h4 className="font-mono text-[11px] uppercase tracking-wider text-neutral-300 mb-3 font-semibold">
                Archival Technology
              </h4>
              <p className="text-neutral-500 text-xs leading-relaxed mb-3">
                Built with Three.js, React Three Fiber, Web Audio API, and Open Library REST APIs.
              </p>
              <button
                onClick={scrollToTop}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg editorial-glass-subtle hover:bg-neutral-800 text-neutral-300 text-xs transition-all cursor-pointer border border-neutral-800"
              >
                <ArrowUp className="w-3.5 h-3.5 text-amber-600" />
                Return to top
              </button>
            </div>
          </div>

          <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-neutral-500">
            <p>&copy; 2026 Bibliotheca 3D. Open Library public domain editions and masterworks.</p>
            <div className="flex items-center gap-6">
              <span className="hover:text-neutral-300 transition-colors cursor-pointer">Open Library API</span>
              <span className="hover:text-neutral-300 transition-colors cursor-pointer">Archival Ethics</span>
              <span className="hover:text-neutral-300 transition-colors cursor-pointer">WebGL Shader Specs</span>
            </div>
          </div>
        </div>
      </footer>

      {/* Global PDF Document Reader */}
      <PdfDocumentReader
        book={pdfBook}
        isOpen={isPdfOpen}
        onClose={() => setIsPdfOpen(false)}
        onSwitchTo3D={handleOpen3DVolume}
      />

      {/* Global Sample Reader Modal */}
      <InstantSampleReader
        book={sampleBook}
        isOpen={isSampleOpen}
        onClose={() => setIsSampleOpen(false)}
        onSwitchTo3D={handleOpen3DVolume}
        onSwitchToPdf={handleOpenPdf}
        onAddToShelf={handleAddedToLibrary}
      />

      {/* Personal Bookshelf Drawer */}
      <PersonalBookshelfDrawer
        isOpen={isBookshelfOpen}
        onClose={() => setIsBookshelfOpen(false)}
        bookshelf={bookshelf}
        onRemoveFromShelf={handleRemoveFromBookshelf}
        onRead3D={handleOpen3DVolume}
        onReadPdf={handleOpenPdf}
      />
    </main>
  );
}
