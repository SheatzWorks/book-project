'use client';

import React, { useState, useEffect, useRef } from 'react';
import { BookItem, BookShowcaseCarouselProps } from '@/types/book';
import { BookCarouselCanvas } from './BookCarouselCanvas';
import { BookMetaOverlay } from './BookMetaOverlay';
import { PdfDocumentReader } from './PdfDocumentReader';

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
  // Signal for the HUD's Next/Prev Spread buttons — nonce distinguishes
  // repeated presses of the same direction.
  const [spreadNav, setSpreadNav] = useState<{ dir: number; nonce: number } | null>(null);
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
  useEffect(() => {
    if (!openBookRequest || !books || books.length === 0) return;
    if (openBookRequest.nonce === lastOpenedNonceRef.current) return;
    lastOpenedNonceRef.current = openBookRequest.nonce;
    const idx = books.findIndex((b) => b.id === openBookRequest.book.id);
    if (idx < 0) return;
    const t = setTimeout(() => {
      setActiveIndex(idx);
      setPdfReaderOpen(false);
      setReadingBookIn3D(openBookRequest.book);
      setCurrentSpread(0);
      onBookSelect?.(openBookRequest.book);
    }, 0);
    return () => clearTimeout(t);
  }, [openBookRequest, books, onBookSelect]);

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
    onBookSelect?.(book);
  };

  const handleClose3DReader = () => {
    setReadingBookIn3D(null);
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
        onClose3DReader={handleClose3DReader}
        soundEnabled={soundEnabled}
        onToggleSound={() => setSoundEnabled((prev) => !prev)}
        currentSpread={currentSpread}
        totalSpreads={totalSpreads}
        onNextSpread={() => {
          setSpreadNav((prev) => ({ dir: 1, nonce: (prev?.nonce ?? 0) + 1 }));
        }}
        onPrevSpread={() => {
          setSpreadNav((prev) => ({ dir: -1, nonce: (prev?.nonce ?? 0) + 1 }));
        }}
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
