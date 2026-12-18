'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { BookItem, BookShowcaseCarouselProps } from '@/types/book';
import { BookCarouselCanvas } from './BookCarouselCanvas';
import { BookMetaOverlay } from './BookMetaOverlay';
import { PdfDocumentReader } from './PdfDocumentReader';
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
  const [pdfBook, setPdfBook] = useState<BookItem | null>(null);
  const [pdfReaderOpen, setPdfReaderOpen] = useState(false);
  // Mount gate: deferred past hydration with a timeout (NOT rAF) so the 3D
  // stage still mounts in tabs that produce no frames yet (background tabs).
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setMounted(true), 0);
    return () => clearTimeout(t);
  }, []);

  // When a new catalog replaces the old one (search change), start at the front.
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

  const handleOpen3DReader = (book: BookItem) => {
    setPdfReaderOpen(false);
    stageReaderHandoff(book);
    router.push(`/read/${readerIdFor(book)}`);
    onBookSelect?.(book);
  };

  const handleOpenPdfReader = (book: BookItem) => {
    setPdfBook(book);
    setPdfReaderOpen(true);
  };

  const handleSwitchTo3D = (book: BookItem) => {
    setPdfReaderOpen(false);
    stageReaderHandoff(book);
    router.push(`/read/${readerIdFor(book)}`);
  };

  return (
    <div className={`relative w-full ${className}`}>
      {/* 3D WebGL Carousel Stage */}
      <div className="overflow-hidden">
        {mounted ? (
          <BookCarouselCanvas
            books={books}
            activeIndex={safeActiveIndex}
            onActiveIndexChange={setActiveIndex}
            onBookSelect={handleOpen3DReader}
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
      </div>

      {/* Carousel Controls & Dual Reader Actions */}
      <BookMetaOverlay
        activeBook={activeBook}
        booksCount={books.length}
        activeIndex={safeActiveIndex}
        onActiveIndexChange={setActiveIndex}
        onOpen3DReader={handleOpen3DReader}
        onOpenPdfReader={handleOpenPdfReader}
      />

      {/* PDF Document Reader Modal */}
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
