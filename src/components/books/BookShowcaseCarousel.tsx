'use client';

import React, { useState, useEffect } from 'react';
import { BookItem, BookShowcaseCarouselProps } from '@/types/book';
import { BookCarouselCanvas } from './BookCarouselCanvas';
import { BookMetaOverlay } from './BookMetaOverlay';
import { InstantSampleReader } from './InstantSampleReader';
import { PdfDocumentReader } from './PdfDocumentReader';
import { CheckCircle2 } from 'lucide-react';

export function BookShowcaseCarousel({
  books = [],
  variant = 'perspective-flow',
  depthPerspective = 1.2,
  tiltSensitivity = 0.4,
  autoRotate = false,
  cameraFov = 44,
  enableKeyboardNav = true,
  onBookSelect,
  onQuickReadSample,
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
  const [sampleModalOpen, setSampleModalOpen] = useState(false);
  const [sampleBook, setSampleBook] = useState<BookItem | null>(null);
  const [wishlist, setWishlist] = useState<Record<string, boolean>>({});
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  // When a new catalog replaces the old one (search / category change),
  // start at the front of the new list.
  const firstBookId = books && books.length > 0 ? books[0].id : null;
  useEffect(() => {
    const raf = requestAnimationFrame(() => setActiveIndex(0));
    return () => cancelAnimationFrame(raf);
  }, [firstBookId]);

  // Honor "Read 3D" requests: select the requested volume in the ring.
  // Runs after the first-book reset above so it wins when both fire together.
  useEffect(() => {
    if (!openBookRequest || !books || books.length === 0) return;
    const idx = books.findIndex((b) => b.id === openBookRequest.book.id);
    if (idx < 0) return;
    const raf = requestAnimationFrame(() => setActiveIndex(idx));
    return () => cancelAnimationFrame(raf);
  }, [openBookRequest, books]);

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

  // Trigger quick read sample modal (2D fallback reader)
  const handleQuickReadSample = (book: BookItem) => {
    setSampleBook(book);
    setSampleModalOpen(true);
    onQuickReadSample?.(book);
  };

  // Shelf action
  const handleAddToShelf = (book: BookItem) => {
    showToast(`"${book.title}" added to your reading shelf.`);
  };

  // Wishlist toggle
  const handleToggleWishlist = (book: BookItem) => {
    const nextState = !wishlist[book.id];
    setWishlist((prev) => ({ ...prev, [book.id]: nextState }));
    showToast(
      nextState
        ? `Added "${book.title}" to your Wishlist`
        : `Removed "${book.title}" from your Wishlist`
    );
  };

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((current) => (current === msg ? null : current));
    }, 3500);
  };

  return (
    <div className={`relative w-full overflow-hidden ${className}`}>
      {/* Toast Notification Alert */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-6 right-6 z-50 flex items-center gap-3 px-5 py-3 rounded-xl bg-neutral-900/95 text-white border border-amber-500/40 shadow-2xl backdrop-blur-xl anim-toast-in"
        >
          <CheckCircle2 className="w-5 h-5 text-amber-400" />
          <span className="text-sm font-medium">{toastMessage}</span>
        </div>
      )}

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
        <div className="w-full h-[480px] md:h-[540px] bg-neutral-950/40 animate-pulse rounded-2xl" />
      )}

      {/* Meta HUD & Controls Overlay with 3D & PDF Dual Formats */}
      <BookMetaOverlay
        activeBook={activeBook}
        booksCount={books.length}
        activeIndex={safeActiveIndex}
        onActiveIndexChange={setActiveIndex}
        onQuickReadSample={handleQuickReadSample}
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
        isWishlisted={!!wishlist[activeBook.id]}
        onToggleWishlist={handleToggleWishlist}
      />

      {/* 1. PDF Document Reader Format */}
      <PdfDocumentReader
        book={pdfBook}
        isOpen={pdfReaderOpen}
        onClose={() => setPdfReaderOpen(false)}
        onSwitchTo3D={handleSwitchTo3D}
      />

      {/* 2. 2D Instant Sample Reader Modal */}
      <InstantSampleReader
        book={sampleBook}
        isOpen={sampleModalOpen}
        onClose={() => setSampleModalOpen(false)}
        onAddToShelf={handleAddToShelf}
        onSwitchTo3D={handleSwitchTo3D}
        onSwitchToPdf={handleOpenPdfReader}
      />
    </div>
  );
}

export default BookShowcaseCarousel;
