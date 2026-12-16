'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { BookItem, BookShowcaseCarouselProps } from '@/types/book';
import { BookCarouselCanvas } from './BookCarouselCanvas';
import { BookMetaOverlay } from './BookMetaOverlay';
import { useGutenbergPages } from '@/lib/useGutenbergPages';

/** Stable address of a volume in the standalone fullscreen reader. */
function readerHref(book: BookItem, mode: '3d' | 'pdf'): string {
  const id = book.gutenbergId ? `pg-${book.gutenbergId}` : book.id;
  return `/read/${id}?mode=${mode}`;
}

export function BookShowcaseCarousel({
  books = [],
  variant = 'perspective-flow',
  depthPerspective = 1.2,
  tiltSensitivity = 0.4,
  autoRotate = false,
  cameraFov = 44,
  enableKeyboardNav = true,
  onBookSelect,
  openBookRequest,
  className = '',
}: BookShowcaseCarouselProps) {
  const router = useRouter();
  const [activeIndex, setActiveIndex] = useState(0);
  // Kept for the canvas/overlay contract; reading happens at /read/[id] now,
  // so this never holds a volume and the ring never morphs into a reader.
  const [readingBookIn3D] = useState<BookItem | null>(null);
  const [currentSpread, setCurrentSpread] = useState(0);
  const [totalSpreads, setTotalSpreads] = useState(1);
  // Reported by the stage: narrow canvases read one page at a time.
  const [singlePageReading, setSinglePageReading] = useState(false);
  // Signal for the HUD's Next/Prev Spread buttons — nonce distinguishes
  // repeated presses of the same direction.
  const [spreadNav, setSpreadNav] = useState<{ dir: number; nonce: number } | null>(null);
  // Absolute page jumps from the contents list / progress scrubber.
  const [gotoPage, setGotoPage] = useState<{ page: number; nonce: number } | null>(null);
  // Chapter starts reported by the open volume, listed in the HUD.
  const [chapters, setChapters] = useState<{ title: string; page: number }[]>([]);
  // Search matches inside the open volume (the pages are already cached, so
  // this never triggers a second download).
  const [searchResults, setSearchResults] = useState<{ page: number; snippet: string }[]>([]);
  const { pages: readingPages } = useGutenbergPages(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  // Mount gate: deferred past hydration with a timeout (NOT rAF) so the 3D
  // stage still mounts in tabs that produce no frames yet (background tabs).
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setMounted(true), 0);
    return () => clearTimeout(t);
  }, []);

  // When a new catalog replaces the old one (search / category change),
  // start at the front of the new list.
  const firstBookId = books && books.length > 0 ? books[0].id : null;
  useEffect(() => {
    const t = setTimeout(() => setActiveIndex(0), 0);
    return () => clearTimeout(t);
  }, [firstBookId]);

  // Honor "Read 3D" requests: surface the volume in the ring. The actual
  // reading experience is the standalone /read/[id] page — a deep link to
  // /?book=… is redirected there by the home page itself.
  const lastOpenedNonceRef = useRef(-1);
  const pendingOpenRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!openBookRequest) return;
    if (openBookRequest.nonce === lastOpenedNonceRef.current) return;
    const list = books ?? [];
    const idx = list.findIndex((b) => b.id === openBookRequest.book.id);
    if (idx < 0) return;

    lastOpenedNonceRef.current = openBookRequest.nonce;
    if (pendingOpenRef.current) clearTimeout(pendingOpenRef.current);
    pendingOpenRef.current = setTimeout(() => {
      pendingOpenRef.current = null;
      setActiveIndex(idx);
    }, 0);
  }, [openBookRequest]);

  // Cancel a still-pending open when this stage unmounts.
  useEffect(() => {
    return () => {
      if (pendingOpenRef.current) clearTimeout(pendingOpenRef.current);
    };
  }, []);

  if (!books || books.length === 0) {
    return (
      <div className="w-full h-80 flex items-center justify-center bg-neutral-900/50 rounded-2xl border border-neutral-800 text-neutral-400">
        No books available to display.
      </div>
    );
  }

  const safeActiveIndex = ((activeIndex % books.length) + books.length) % books.length;
  const activeBook = books[safeActiveIndex] || books[0];

  // Trigger 3D Book Open → the standalone fullscreen reader.
  const handleOpen3DReader = (book: BookItem) => {
    router.push(readerHref(book, '3d'));
  };

  const handleClose3DReader = () => {
    setSearchResults([]);
  };

  /** Case-insensitive phrase search over the open volume's paginated text. */
  const handleSearch = (query: string) => {
    const needle = query.trim().toLowerCase();
    if (needle.length < 2) {
      setSearchResults([]);
      return;
    }
    const results: { page: number; snippet: string }[] = [];
    for (let i = 0; i < readingPages.length && results.length < 80; i++) {
      const text = readingPages[i]?.paragraphs?.join(' ') ?? '';
      const at = text.toLowerCase().indexOf(needle);
      if (at < 0) continue;
      const from = Math.max(0, at - 40);
      results.push({
        page: i,
        snippet:
          `${from > 0 ? '…' : ''}${text.slice(from, at + needle.length + 60).replace(/\s+/g, ' ').trim()}…`,
      });
    }
    setSearchResults(results);
  };

  // Trigger PDF Document Reader Format → the standalone fullscreen reader.
  const handleOpenPdfReader = (book: BookItem) => {
    router.push(readerHref(book, 'pdf'));
  };

  return (
    <div className={`relative w-full overflow-hidden ${className}`}>
      {/* 3D WebGL Canvas Layer (Infinite Loop + 3D Open Book) */}
      {mounted ? (
        <BookCarouselCanvas
          books={books}
          activeIndex={safeActiveIndex}
          onActiveIndexChange={setActiveIndex}
          onBookSelect={handleOpen3DReader}
          readingBook={readingBookIn3D}
          onCloseReadingBook={handleClose3DReader}
          soundEnabled={soundEnabled}
          onSpreadChange={(spread, total) => {
            setCurrentSpread(spread);
            setTotalSpreads(total);
          }}
          onReadingFocusChange={setSinglePageReading}
          gotoPage={gotoPage}
          onChaptersChange={setChapters}
          onReadingSwipe={(dir) =>
            setSpreadNav((prev) => ({ dir, nonce: (prev?.nonce ?? 0) + 1 }))
          }
          spreadNav={spreadNav}
          variant={variant}
          depthPerspective={depthPerspective}
          tiltSensitivity={tiltSensitivity}
          autoRotate={autoRotate}
          cameraFov={cameraFov}
          enableKeyboardNav={enableKeyboardNav}
        />
      ) : (
        <div className="w-full h-[480px] md:h-[540px] bg-[#ece3cd] animate-pulse rounded-2xl" />
      )}

      {/* Meta HUD & Controls Overlay with 3D & PDF Dual Formats */}
      <BookMetaOverlay
        activeBook={activeBook}
        booksCount={books.length}
        activeIndex={safeActiveIndex}
        onActiveIndexChange={setActiveIndex}
        onOpen3DReader={handleOpen3DReader}
        onOpenPdfReader={handleOpenPdfReader}
        isReadingIn3D={!!readingBookIn3D}
        readingBook={readingBookIn3D}
        onClose3DReader={handleClose3DReader}
        soundEnabled={soundEnabled}
        onToggleSound={() => setSoundEnabled((prev) => !prev)}
        currentSpread={currentSpread}
        totalSpreads={totalSpreads}
        singlePage={singlePageReading}
        chapters={chapters}
        onJumpToPage={(page) =>
          setGotoPage((prev) => ({ page, nonce: (prev?.nonce ?? 0) + 1 }))
        }
        onNextSpread={() => {
          setSpreadNav((prev) => ({ dir: 1, nonce: (prev?.nonce ?? 0) + 1 }));
        }}
        onPrevSpread={() => {
          setSpreadNav((prev) => ({ dir: -1, nonce: (prev?.nonce ?? 0) + 1 }));
        }}
        onSearch={handleSearch}
        searchResults={searchResults}
      />
    </div>
  );
}

export default BookShowcaseCarousel;
