'use client';

import React, { useState, useEffect, useRef } from 'react';
import { BookItem, BookShowcaseCarouselProps } from '@/types/book';
import { BookCarouselCanvas } from './BookCarouselCanvas';
import { BookMetaOverlay } from './BookMetaOverlay';
import { PdfDocumentReader } from './PdfDocumentReader';
import { useGutenbergPages } from '@/lib/useGutenbergPages';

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
  const [activeIndex, setActiveIndex] = useState(0);
  const [readingBookIn3D, setReadingBookIn3D] = useState<BookItem | null>(null);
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
  const { pages: readingPages } = useGutenbergPages(readingBookIn3D);
  const [pdfBook, setPdfBook] = useState<BookItem | null>(null);
  const [pdfReaderOpen, setPdfReaderOpen] = useState(false);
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

  // Honor "Read 3D" requests: surface the volume in the ring AND open the
  // 3D reader immediately — the catalog button must never just highlight.
  // The nonce is consumed once: catalog appends replace the books array and
  // must not re-open a reader the visitor already closed.
  // Runs after the first-book reset above so it wins when both fire together.
  const lastOpenedNonceRef = useRef(-1);
  // The catalog hands us a fresh `books` array on every parent render, so the
  // request must not depend on it: reading the list from a ref keeps the
  // effect from re-running (and cancelling its own deferred open) mid-flight.
  const booksRef = useRef(books);
  const pendingOpenRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Declared before the request effect below so the latest catalog is already
  // in the ref when a request arrives in the same commit.
  useEffect(() => {
    booksRef.current = books;
  }, [books]);

  useEffect(() => {
    if (!openBookRequest) return;
    if (openBookRequest.nonce === lastOpenedNonceRef.current) return;
    const list = booksRef.current ?? [];
    const idx = list.findIndex((b) => b.id === openBookRequest.book.id);
    if (idx < 0) return;

    const book = list[idx];
    // Consume the request once, then open on the next tick. The timer is kept
    // in a ref (never cancelled by a re-render) so a catalog update landing in
    // the same frame cannot swallow the request.
    lastOpenedNonceRef.current = openBookRequest.nonce;
    if (pendingOpenRef.current) clearTimeout(pendingOpenRef.current);
    pendingOpenRef.current = setTimeout(() => {
      pendingOpenRef.current = null;
      setActiveIndex(idx);
      setPdfReaderOpen(false);
      setReadingBookIn3D(book);
      setCurrentSpread(0);
      // A shared link can point at a page; the reader holds the jump until the
      // text is paginated.
      if (typeof openBookRequest.page === 'number') {
        setGotoPage((prev) => ({ page: openBookRequest.page as number, nonce: (prev?.nonce ?? 0) + 1 }));
      }
      onBookSelect?.(book);
    }, 0);
  }, [openBookRequest, onBookSelect]);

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

  // Trigger 3D Book Open
  const handleOpen3DReader = (book: BookItem) => {
    setPdfReaderOpen(false);
    setReadingBookIn3D(book);
    setCurrentSpread(0);
    setSearchResults([]);
    onBookSelect?.(book);
  };

  const handleClose3DReader = () => {
    setReadingBookIn3D(null);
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

  // Trigger PDF Document Reader Format
  const handleOpenPdfReader = (book: BookItem) => {
    setReadingBookIn3D(null);
    setPdfBook(book);
    setPdfReaderOpen(true);
  };

  // Switch from PDF Reader to 3D Physical Book
  const handleSwitchTo3D = (book: BookItem) => {
    setPdfReaderOpen(false);
    setReadingBookIn3D(book);
    setCurrentSpread(0);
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

      {/* 1. PDF Document Reader Format */}
      <PdfDocumentReader
        book={pdfBook}
        isOpen={pdfReaderOpen}
        onClose={() => setPdfReaderOpen(false)}
        onSwitchTo3D={handleSwitchTo3D}
      />
    </div>
  );
}

export default BookShowcaseCarousel;
