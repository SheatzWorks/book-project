'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { BookItem, BookShowcaseCarouselProps } from '@/types/book';
import { BookCarouselCanvas } from './BookCarouselCanvas';
import { BookMetaOverlay } from './BookMetaOverlay';
import { PdfDocumentReader } from './PdfDocumentReader';
import { useGutenbergPages } from '@/lib/useGutenbergPages';
import { stageReaderHandoff, readerIdFor } from '@/lib/readerHandoff';

export function BookShowcaseCarousel({
  books = [],
  variant = 'perspective-flow',
  depthPerspective = 1.2,
  tiltSensitivity = 0.4,
  autoRotate = false,
  cameraFov = 44,
  enableKeyboardNav = true,
  onBookSelect,
  className = '',
}: BookShowcaseCarouselProps) {
  const router = useRouter();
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

  if (!books || books.length === 0) {
    return (
      <div className="w-full h-80 flex items-center justify-center bg-neutral-900/50 rounded-2xl border border-neutral-800 text-neutral-400">
        No books available to display.
      </div>
    );
  }

  const safeActiveIndex = ((activeIndex % books.length) + books.length) % books.length;
  const activeBook = books[safeActiveIndex] || books[0];

  // Trigger 3D Book Open: the standalone reader page — the same full-screen
  // route the catalog's "Read 3D" button and the PDF reader hand over to.
  const handleOpen3DReader = (book: BookItem) => {
    setPdfReaderOpen(false);
    stageReaderHandoff(book);
    router.push(`/read/${readerIdFor(book)}`);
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

  // Switch from PDF Reader to 3D Physical Book — the standalone reader page.
  const handleSwitchTo3D = (book: BookItem) => {
    setPdfReaderOpen(false);
    stageReaderHandoff(book);
    router.push(`/read/${readerIdFor(book)}`);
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
