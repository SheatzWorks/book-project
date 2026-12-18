'use client';

import React, { useState, useEffect, useRef } from 'react';
import { BookItem } from '@/types/book';
import { getBookPdfUrl } from '@/lib/bookReaderContent';
import { PageContent } from './textures';
import { useModalTransition, useScrollLock, useFocusTrap } from '@/lib/ui-hooks';
import { useGutenbergPages } from '@/lib/useGutenbergPages';
import { loadReadingPosition, saveReadingPosition } from '@/lib/readingProgress';
import { useBookVoice } from '@/lib/reader/useBookVoice';
import { useSpreadSummaries } from '@/lib/reader/useSpreadSummaries';
import {
  X,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Download,
  BookOpen,
  FileText,
  Columns,
  Square,
  List,
  Play,
  Volume2,
  Loader2,
} from 'lucide-react';

interface PdfDocumentReaderProps {
  book: BookItem | null;
  isOpen: boolean;
  onClose: () => void;
  onSwitchTo3D?: (book: BookItem) => void;
}

export function PdfDocumentReader({
  book,
  isOpen,
  onClose,
  onSwitchTo3D,
}: PdfDocumentReaderProps) {
  const [currentPage, setCurrentPage] = useState(1);
  const [zoomLevel, setZoomLevel] = useState<number>(100);
  const [viewMode, setViewMode] = useState<'double' | 'single'>('double');
  const [showThumbnails, setShowThumbnails] = useState(false);
  const [hasRestoredPosition, setHasRestoredPosition] = React.useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [prevBookId, setPrevBookId] = useState(book?.id);

  // Mount/exit lifecycle: scroll lock + focus containment (Escape already
  // handled by the reader's own shortcut map below).
  const { mounted, visible } = useModalTransition(isOpen);
  useScrollLock(mounted);
  useFocusTrap(dialogRef, mounted);

  // Remember where the visitor was when the document opens and put them back
  // there on close, so a quick look at a scan never costs a scroll back down
  // the catalog.
  const returnScrollRef = useRef<number | null>(null);
  useEffect(() => {
    if (isOpen) {
      if (returnScrollRef.current === null) returnScrollRef.current = window.scrollY;
      return;
    }
    const restoreTo = returnScrollRef.current;
    if (restoreTo !== null) {
      returnScrollRef.current = null;
      window.scrollTo({ top: restoreTo });
    }
  }, [isOpen]);

  // Real full text for Project Gutenberg volumes; generated archival
  // pages otherwise (or while the full text is still loading).
  const { pages, realPending } = useGutenbergPages(book);
  const pagesReady =
    Boolean(book) &&
    !realPending &&
    pages.length > 0 &&
    pages[0]?.chapterHeading !== 'Loading' &&
    pages[0]?.chapterHeading !== 'Full text unavailable';

  const pdfStep = viewMode === 'double' ? 2 : 1;
  const { getSummaryText, subscribeSummaryStream, prefetchNext } = useSpreadSummaries(pages, book, {
    ready: pagesReady,
    step: pdfStep,
  });
  const voice = useBookVoice({
    pages,
    step: pdfStep,
    voice: 'expr-voice-3-f',
    speed: 1,
    subscribeSummaryStream,
    prefetchNextSummary: prefetchNext,
    getSummaryText,
  });
  const warmVoiceRef = React.useRef(voice.warm);
  React.useEffect(() => {
    warmVoiceRef.current = voice.warm;
  });
  React.useEffect(() => {
    if (isOpen && pagesReady) warmVoiceRef.current();
  }, [isOpen, pagesReady]);
  React.useEffect(() => {
    if (book) voice.rememberBook(book.id);
  }, [book, voice]);
  React.useEffect(() => {
    voice.setOnAdvance((nextPage: number) => {
      // The voice counts pages from 0; the PDF reader counts from 1.
      setCurrentPage(Math.max(1, nextPage + 1));
    });
  }, [voice]);

  // Stop audio immediately when the modal closes (the component stays mounted
  // for exit transitions).
  const voiceStopRef = React.useRef(voice.stop);
  React.useEffect(() => {
    voiceStopRef.current = voice.stop;
  });
  React.useEffect(() => {
    if (!isOpen) voiceStopRef.current();
  }, [isOpen]);

  // Keep the voice on the exact displayed page for both Full Book and Summary.
  const voiceSyncRef = React.useRef(voice.syncTo);
  const consumeRef = React.useRef(voice.consumeSelfAdvance);
  const clearFlagRef = React.useRef(voice.clearSelfAdvance);
  React.useEffect(() => {
    voiceSyncRef.current = voice.syncTo;
    consumeRef.current = voice.consumeSelfAdvance;
    clearFlagRef.current = voice.clearSelfAdvance;
  });
  const lastPdfPageRef = React.useRef(currentPage);
  React.useEffect(() => {
    const prev = lastPdfPageRef.current;
    lastPdfPageRef.current = currentPage;
    if (prev === currentPage) return;
    if (consumeRef.current()) return;
    voiceSyncRef.current(Math.max(0, currentPage - 1));
  }, [currentPage]);

  const totalPages = pages.length;
  const pdfUrl = book ? getBookPdfUrl(book) : '#';

  // Load saved 0-based position once per book (deferred so the effect body
  // never sets state synchronously; render-phase reset clears the flag when
  // book.id changes).
  React.useEffect(() => {
    if (book?.id && !hasRestoredPosition) {
      const t = setTimeout(() => {
        const saved = loadReadingPosition(book.id);
        setCurrentPage(saved + 1);
        setHasRestoredPosition(true);
      }, 0);
      return () => clearTimeout(t);
    }
  }, [book?.id, hasRestoredPosition]);

  // Save 0-based position on page change (debounced), matching the 3D reader.
  const saveTimerRef = React.useRef<NodeJS.Timeout | null>(null);
  React.useEffect(() => {
    if (!book || !isOpen || !hasRestoredPosition || pages.length < 2) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(
      () => saveReadingPosition(book.id, Math.max(0, currentPage - 1)),
      500
    );
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [book, isOpen, hasRestoredPosition, pages.length, currentPage]);


  // Reset page when book changes (render-phase, no useEffect needed)
  if (book?.id !== prevBookId) {
    setPrevBookId(book?.id);
    setCurrentPage(1);
    setHasRestoredPosition(false);
  }

  // In two-page mode the left page of a spread is always odd, so the last
  // reachable cursor is the last odd page (an even book would otherwise land
  // on a spread whose recto doesn't exist).
  const lastSpreadStart = totalPages % 2 === 0 ? totalPages - 1 : totalPages;

  const handleNext = React.useCallback(() => {
    clearFlagRef.current();
    if (viewMode === 'double') {
      setCurrentPage((p) => Math.min(lastSpreadStart, p + 2));
    } else {
      setCurrentPage((p) => Math.min(totalPages, p + 1));
    }
  }, [totalPages, lastSpreadStart, viewMode]);

  const handlePrev = React.useCallback(() => {
    clearFlagRef.current();
    const step = viewMode === 'double' ? 2 : 1;
    setCurrentPage((p) => Math.max(1, p - step));
  }, [viewMode]);

  const handleZoomIn = () => {
    setZoomLevel((z) => Math.min(150, z + 15));
  };

  const handleZoomOut = () => {
    setZoomLevel((z) => Math.max(70, z - 15));
  };

  const handleResetZoom = () => {
    setZoomLevel(100);
  };

  // Handle keyboard shortcuts
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) return;

      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        handlePrev();
      } else if (e.key === 'Escape') {
        onClose();
      } else if (e.key === '+' || e.key === '=') {
        handleZoomIn();
      } else if (e.key === '-') {
        handleZoomOut();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, currentPage, totalPages, viewMode, handleNext, handlePrev, onClose]);

  if (!mounted || !book) return null;

  // Pages to display in current view
  const currentLeftPageNumber = viewMode === 'double'
    ? (currentPage % 2 === 0 ? currentPage - 1 : currentPage)
    : currentPage;
  const currentRightPageNumber = currentLeftPageNumber + 1;

  const leftPage = pages[currentLeftPageNumber - 1];
  const rightPage = viewMode === 'double' ? pages[currentRightPageNumber - 1] : null;

  // A full Gutenberg text is ~1,000+ pages; rendering every thumbnail would
  // lock the main thread. Only the pages around the reader are listed.
  const THUMB_WINDOW = 40;
  const thumbsStart = Math.max(0, currentPage - THUMB_WINDOW);
  const thumbsEnd = Math.min(pages.length, currentPage + THUMB_WINDOW);

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={`PDF Document: ${book.title}`}
      className={`fixed inset-0 z-50 flex flex-col bg-[#f3ecdb] text-[#33291d] select-none ${
        visible ? 'anim-fade-in' : 'anim-fade-out'
      }`}
    >
      {/* 1. PDF DOCUMENT TOP TOOLBAR (Acrobat / Editorial Reader Standard) */}
      <header className="h-14 bg-[#faf6ea] border-b border-[#e3d8c1] px-4 flex items-center justify-between gap-3 shrink-0 shadow-md">
        {/* Left: Book Meta & Document Type */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-600 shrink-0">
            <FileText className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-medium text-[#2e261a] truncate">
                {book.title}
              </h3>
              <span className="hidden sm:inline-block text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-red-100 text-red-700 border border-red-300">
                PDF Document
              </span>
            </div>
            <p className="text-xs text-neutral-400 truncate">
              {book.author} &bull; {book.publishedYear || 'Open Library Record'}
            </p>
          </div>
        </div>

        {/* Center: Mode Switcher & PDF Controls */}
        <div className="flex items-center gap-2">
          {/* Format Switcher: 3D vs PDF */}
          <div className="hidden md:flex items-center bg-neutral-900 rounded-lg p-0.5 border border-neutral-700/60 text-xs">
            {onSwitchTo3D && (
              <button
                onClick={() => {
                  onClose();
                  onSwitchTo3D(book);
                }}
                className="flex items-center gap-1.5 px-3 py-1 rounded-md text-neutral-400 hover:text-amber-700 transition-colors cursor-pointer"
                title="Switch to Interactive 3D Book Mode"
              >
                <BookOpen className="w-3.5 h-3.5 text-amber-600" />
                <span>3D Book</span>
              </button>
            )}
            <span className="flex items-center gap-1.5 px-3 py-1 rounded-md bg-amber-400 text-neutral-950 font-semibold shadow-sm">
              <FileText className="w-3.5 h-3.5 text-red-600" />
              <span>PDF Reader</span>
            </span>
          </div>

          {/* View Mode Toggle: Two-Page vs Single Page */}
          <div className="hidden sm:flex items-center bg-neutral-900 rounded-lg p-0.5 border border-neutral-700/60 text-xs">
            <button
              onClick={() => setViewMode('double')}
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                viewMode === 'double' ? 'bg-[#3a2f1d] text-[#f0c36a]' : 'text-neutral-400 hover:text-neutral-200'
              }`}
              title="Two-Page Book Spread"
            >
              <Columns className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setViewMode('single')}
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                viewMode === 'single' ? 'bg-[#3a2f1d] text-[#f0c36a]' : 'text-neutral-400 hover:text-neutral-200'
              }`}
              title="Single Page Mode"
            >
              <Square className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Zoom Controls */}
          <div className="flex items-center bg-neutral-900 rounded-lg px-1.5 py-0.5 border border-neutral-700/60 text-xs">
            <button
              onClick={handleZoomOut}
              disabled={zoomLevel <= 70}
              className="p-1 text-neutral-400 hover:text-neutral-200 disabled:opacity-40 cursor-pointer"
              title="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={handleResetZoom}
              className="px-1.5 font-mono text-[11px] text-neutral-300 hover:text-[#7a4a10] cursor-pointer"
              title="Reset Zoom to 100%"
            >
              {zoomLevel}%
            </button>
            <button
              onClick={handleZoomIn}
              disabled={zoomLevel >= 150}
              className="p-1 text-neutral-400 hover:text-neutral-200 disabled:opacity-40 cursor-pointer"
              title="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Right: Archival PDF Actions & Close */}
        <div className="flex items-center gap-2">
          {/* Thumbnails Sidebar Toggle */}
          <button
            onClick={() => setShowThumbnails((prev) => !prev)}
            className={`p-2 rounded-lg border text-xs transition-colors cursor-pointer ${
              showThumbnails
                ? 'bg-amber-400/20 text-amber-700 border-amber-400/40'
                : 'bg-neutral-900 border-neutral-700/60 text-neutral-400 hover:text-neutral-200'
            }`}
            title="Toggle Page Navigation Thumbnails"
          >
            <List className="w-4 h-4" />
          </button>

          {/* Download Archival PDF Link */}
          <a
            href={pdfUrl}
            target="_blank"
            rel="noopener noreferrer"
            download
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 active:scale-95 text-neutral-200 text-xs font-medium border border-neutral-700/80 transition-all cursor-pointer"
            title="Download or open complete public domain PDF document"
          >
            <Download className="w-3.5 h-3.5 text-amber-600" />
            <span>Download Full Text</span>
          </a>

          {/* Close Reader */}
          <button
            onClick={onClose}
            className="p-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-400 hover:text-[#7a4a10] transition-colors cursor-pointer border border-neutral-700/60"
            title="Close PDF Document (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* 2. MAIN READER CANVAS AREA */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Left Thumbnails / Outline Drawer */}
        {showThumbnails && (
          <aside className="w-64 bg-[#faf6ea] border-r border-[#e3d8c1] flex flex-col shrink-0 z-20 anim-sidebar-in">
            <div className="p-3 border-b border-[#2d2e33] flex items-center justify-between text-xs font-mono text-neutral-400">
              <span>DOCUMENT PAGES ({totalPages})</span>
              <button
                onClick={() => setShowThumbnails(false)}
                className="text-neutral-500 hover:text-neutral-300"
              >
                &times;
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              {thumbsStart > 0 && (
                <p className="text-[10px] font-mono text-neutral-500 text-center py-1">
                  {thumbsStart} earlier {thumbsStart === 1 ? 'page' : 'pages'}
                </p>
              )}
              {pages.slice(thumbsStart, thumbsEnd).map((p) => {
                const isActive = viewMode === 'double'
                  ? p.pageNumber === currentLeftPageNumber || p.pageNumber === currentRightPageNumber
                  : p.pageNumber === currentPage;
                return (
                  <button
                    key={p.pageNumber}
                    onClick={() => setCurrentPage(p.pageNumber)}
                    className={`w-full text-left p-2.5 rounded-xl border transition-all cursor-pointer flex gap-3 items-center ${
                      isActive
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 ring-1 ring-amber-500/30'
                        : 'bg-neutral-900/60 border-neutral-800 text-neutral-400 hover:border-neutral-700'
                    }`}
                  >
                    <div className="w-8 h-10 rounded bg-[#fdfbf7] text-[#1c1917] flex items-center justify-center text-[10px] font-mono font-bold shadow-sm shrink-0">
                      {p.pageNumber}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-serif truncate text-neutral-200">
                        {p.chapterHeading || `Page ${p.pageNumber}`}
                      </p>
                      <p className="text-[10px] text-neutral-500 truncate font-sans">
                        {p.paragraphs[0]?.slice(0, 36) || '...'}
                      </p>
                    </div>
                  </button>
                );
              })}
              {thumbsEnd < pages.length && (
                <p className="text-[10px] font-mono text-neutral-500 text-center py-1">
                  {pages.length - thumbsEnd} later {pages.length - thumbsEnd === 1 ? 'page' : 'pages'}
                </p>
              )}
            </div>
          </aside>
        )}

        {/* Viewport Scroll Canvas */}
        <main
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto overflow-x-auto flex items-center justify-center p-4 sm:p-8 bg-[#e9e0c9] relative"
        >
          {/* Zoom Wrapper */}
          <div
            style={{ zoom: zoomLevel / 100 }}
            className={`flex items-start justify-center gap-4 max-w-full ${
              viewMode === 'double' ? 'flex-row' : 'flex-col items-center'
            }`}
          >
            {/* Left Page Sheet */}
            {leftPage && (
              <PdfPageSheet
                page={leftPage}
                book={book}
                isLeftPage={true}
              />
            )}

            {/* Right Page Sheet (Double Page Mode) */}
            {viewMode === 'double' && rightPage && (
              <PdfPageSheet
                page={rightPage}
                book={book}
                isLeftPage={false}
              />
            )}
          </div>
        </main>
      </div>

      {/* 3. PDF FOOTER PAGINATION BAR */}
      <footer className="h-12 bg-[#faf6ea] border-t border-[#e3d8c1] px-4 flex items-center justify-between gap-3 text-xs text-neutral-400 shrink-0">
        {/* Left: Audio controls + Quick Switcher to 3D */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => voice.toggle('full', Math.max(0, currentPage - 1))}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-500 hover:bg-amber-600 text-white text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
            title={
              voice.state.program === 'full' &&
              (voice.state.status === 'speaking' || voice.state.status === 'preparing')
                ? 'Pause reading'
                : 'Read this book aloud from the displayed page'
            }
            disabled={!pagesReady}
          >
            {voice.state.status === 'preparing' && voice.state.program === 'full' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : voice.state.program === 'full' && voice.state.status === 'speaking' ? (
              <Square className="w-3.5 h-3.5" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">{voice.state.status === 'paused' && voice.state.program === 'full' ? 'Resume' : 'Full Book'}</span>
          </button>
          <button
            onClick={() => voice.toggle('summary', Math.max(0, currentPage - 1))}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-500 hover:bg-blue-600 text-white text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
            title={
              voice.state.program === 'summary' &&
              (voice.state.status === 'speaking' || voice.state.status === 'preparing')
                ? 'Pause summary reading'
                : 'Listen to the summary of the displayed pages'
            }
            disabled={!pagesReady}
          >
            {voice.state.status === 'preparing' && voice.state.program === 'summary' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : voice.state.program === 'summary' && voice.state.status === 'speaking' ? (
              <Square className="w-3.5 h-3.5" />
            ) : (
              <Volume2 className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">{voice.state.status === 'paused' && voice.state.program === 'summary' ? 'Resume' : 'Summary'}</span>
          </button>
          {voice.state.error && (
            <span role="alert" className="text-[11px] text-red-700 truncate max-w-[160px]" title={voice.state.error}>
              {voice.state.error}
            </span>
          )}
          {onSwitchTo3D && (
            <button
              onClick={() => {
                onClose();
                onSwitchTo3D(book);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-400/10 hover:bg-amber-400/20 text-amber-700 text-xs font-medium border border-amber-400/30 transition-colors cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Read in 3D Volume</span>
            </button>
          )}
        </div>

        {/* Center: Pagination Buttons & Page Counter */}
        <div className="flex items-center gap-2">
          <button
            onClick={handlePrev}
            disabled={currentPage <= 1}
            className="p-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 disabled:opacity-30 text-neutral-300 transition-colors cursor-pointer border border-neutral-700"
            title="Previous Page (ArrowLeft)"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-1.5 font-mono text-xs text-neutral-300 px-2 py-1 rounded bg-neutral-900 border border-neutral-800">
            <span>Page</span>
            <input
              type="number"
              min={1}
              max={totalPages}
              value={currentPage}
              onChange={(e) => {
                const val = parseInt(e.target.value, 10);
                if (!isNaN(val) && val >= 1 && val <= totalPages) {
                  clearFlagRef.current();
                  setCurrentPage(val);
                }
              }}
              className="w-10 text-center bg-transparent border-b border-neutral-700 focus:outline-none focus:border-amber-400 font-bold text-amber-700"
            />
            <span className="text-neutral-500">/ {totalPages}</span>
          </div>

          <button
            onClick={handleNext}
            disabled={viewMode === 'double' ? currentRightPageNumber >= totalPages : currentPage >= totalPages}
            className="p-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 disabled:opacity-30 text-neutral-300 transition-colors cursor-pointer border border-neutral-700"
            title="Next Page (ArrowRight)"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Right: Keyboard navigation hint */}
        <div className="hidden md:flex items-center gap-2 font-mono text-[11px] text-neutral-500">
          <span>&larr; &rarr; to turn</span>
          <span>&bull;</span>
          <span>+/- to zoom</span>
        </div>
      </footer>
    </div>
  );
}

/**
 * Authentic Archival PDF Document Sheet
 * Precision margins, running headers, folio numbers, and crisp typography.
 */
function PdfPageSheet({
  page,
  book,
  isLeftPage,
}: {
  page: PageContent;
  book: BookItem;
  isLeftPage: boolean;
}) {
  return (
    <article
      className="w-[440px] sm:w-[500px] md:w-[540px] min-h-[720px] sm:min-h-[760px] md:min-h-[800px] bg-[#fbf9f4] text-[#1c1917] p-8 sm:p-10 md:p-12 rounded-sm shadow-2xl flex flex-col justify-between border border-[#e5decb] relative select-text"
      style={{
        boxShadow: isLeftPage
          ? '-6px 6px 20px rgba(0, 0, 0, 0.35), inset -8px 0 12px rgba(60, 40, 20, 0.04)'
          : '6px 6px 20px rgba(0, 0, 0, 0.35), inset 8px 0 12px rgba(60, 40, 20, 0.04)',
      }}
    >
      {/* 1. PDF Running Header */}
      <header className="pb-3 border-b border-neutral-300/80 flex items-center justify-between text-[11px] font-serif text-neutral-600 tracking-wider">
        <span className="uppercase tracking-widest">
          {isLeftPage ? book.title : page.chapterHeading || book.author}
        </span>
        <span className="font-mono text-neutral-500 text-[10px]">
          OPEN LIBRARY FOLIO
        </span>
      </header>

      {/* 2. Main Page Content */}
      <div className="my-auto py-4 space-y-4">
        {/* Chapter Heading (if page starts chapter) */}
        {page.chapterHeading && (
          <div className="text-center my-4">
            <h2 className="text-xl sm:text-2xl font-serif font-bold text-[#111827] tracking-tight">
              {page.chapterHeading}
            </h2>
            <div className="w-16 h-0.5 bg-amber-600/60 mx-auto mt-2" />
          </div>
        )}

        {/* Paragraphs with Indentation & Proper Justification */}
        {page.paragraphs.map((para, idx) => (
          <p
            key={idx}
            className={`text-[15px] sm:text-[16px] leading-[1.75] font-serif text-neutral-800 text-justify ${
              idx === 0 && !page.chapterHeading ? 'indent-6' : ''
            }`}
          >
            {para}
          </p>
        ))}
      </div>

      {/* 3. PDF Footer Page Number */}
      <footer className="pt-4 border-t border-neutral-300/60 flex items-center justify-between text-xs font-serif text-neutral-500">
        <span>{isLeftPage ? page.pageNumber : ''}</span>
        <span className="text-[10px] font-mono text-neutral-400 tracking-widest uppercase">
          {book.publishedYear ? `Edition ${book.publishedYear}` : 'Public Domain'}
        </span>
        <span>{!isLeftPage ? page.pageNumber : ''}</span>
      </footer>
    </article>
  );
}

export default PdfDocumentReader;