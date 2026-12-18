'use client';

import React, { useState, useEffect, useRef } from 'react';
import { BookItem } from '@/types/book';
import {
  useModalTransition,
  useScrollLock,
  useFocusTrap,
} from '@/lib/ui-hooks';
import {
  X,
  ChevronLeft,
  ChevronRight,
  BookOpen,
  Bookmark,
  FileText,
} from 'lucide-react';
import { useGutenbergPages } from '@/lib/useGutenbergPages';
import { saveReadingPosition } from '@/lib/readingProgress';

interface InstantSampleReaderProps {
  book: BookItem | null;
  isOpen: boolean;
  onClose: () => void;
  /** Save this volume to the reader's personal shelf. */
  onAddToShelf?: (book: BookItem) => void;
  onSwitchTo3D?: (book: BookItem) => void;
  onSwitchToPdf?: (book: BookItem) => void;
}

type ReaderTheme = 'sepia' | 'light' | 'dark' | 'oled';
type FontFamily = 'serif' | 'sans' | 'mono';

const BOOKMARKS_KEY = 'bibliotheca_bookmarks';

function readBookmarks(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(BOOKMARKS_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, number>)
      : {};
  } catch {
    return {};
  }
}

function writeBookmark(bookId: string, pageIndex: number | null): void {
  if (typeof window === 'undefined') return;
  try {
    const all = readBookmarks();
    if (pageIndex === null) delete all[bookId];
    else all[bookId] = pageIndex;
    window.localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(all));
  } catch {
    // Private browsing or quota full.
  }
}

export function InstantSampleReader({
  book,
  isOpen,
  onClose,
  onAddToShelf,
  onSwitchTo3D,
  onSwitchToPdf,
}: InstantSampleReaderProps) {
  const [currentPage, setCurrentPage] = useState(0);
  const [prevBookId, setPrevBookId] = useState(book?.id);
  const [theme, setTheme] = useState<ReaderTheme>('sepia');
  const [fontSize, setFontSize] = useState<number>(18);
  const [fontFamily, setFontFamily] = useState<FontFamily>('serif');
  const [bookmarkedPage, setBookmarkedPage] = useState<number | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const hasNavigatedRef = useRef(false);

  // Mount/exit lifecycle: stays mounted through the exit animation, locks
  // background scroll, and keeps Tab focus inside the reader.
  const { mounted, visible } = useModalTransition(isOpen);
  useScrollLock(mounted);
  useFocusTrap(modalRef, mounted);

  // Real full text for Project Gutenberg volumes; generated archival
  // pages otherwise (or while the full text is still loading).
  const { pages: generatedPages } = useGutenbergPages(book);

  // Keep the structured pages so the running chapter heading tracks the
  // page actually being read (real Gutenberg text carries its own headings).
  const pageItems = React.useMemo(() => generatedPages, [generatedPages]);

  const totalPages = pageItems.length;
  const progressPercent = totalPages > 0 ? Math.round(((currentPage + 1) / totalPages) * 100) : 0;

  // Save position on page change only after the user turns a page and real
  // pages are available, so peeking at a sample never clears a 3D bookmark.
  const saveTimerRef = React.useRef<NodeJS.Timeout | null>(null);
  React.useEffect(() => {
    if (!isOpen || !book || !hasNavigatedRef.current || pageItems.length < 2) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => saveReadingPosition(book.id, currentPage), 500);
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [isOpen, book, currentPage, pageItems.length]);

  // Load persisted bookmark and reset navigation flag on book change.
  useEffect(() => {
    hasNavigatedRef.current = false;
    if (!book?.id) return;
    const t = setTimeout(() => {
      const saved = readBookmarks()[book.id];
      setBookmarkedPage(typeof saved === 'number' ? saved : null);
    }, 0);
    return () => clearTimeout(t);
  }, [book?.id]);

  // Reset page when book changes without setState in effect
  if (book?.id !== prevBookId) {
    setPrevBookId(book?.id);
    setCurrentPage(0);
    setBookmarkedPage(null);
  }

  const isBookmarked = bookmarkedPage === currentPage;

  const handleToggleBookmark = () => {
    if (!book) return;
    const next = isBookmarked ? null : currentPage;
    setBookmarkedPage(next);
    writeBookmark(book.id, next);
  };

  const handlePrevPage = React.useCallback(() => {
    hasNavigatedRef.current = true;
    setCurrentPage((p) => Math.max(0, p - 1));
  }, []);

  const handleNextPage = React.useCallback(() => {
    hasNavigatedRef.current = true;
    setCurrentPage((p) => Math.min(totalPages - 1, p + 1));
  }, [totalPages]);

  // Handle escape and arrow keys
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') handleNextPage();
      if (e.key === 'ArrowLeft') handlePrevPage();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, handleNextPage, handlePrevPage]);

  if (!mounted || !book) return null;

  const currentPageData = pageItems[currentPage];
  const chapterTitle =
    currentPageData?.chapterHeading ||
    book.sampleExcerpt?.chapter ||
    `Page ${currentPage + 1}`;

  // Theme styling configurations
  const themeStyles: Record<
    ReaderTheme,
    { bg: string; text: string; header: string; border: string; accent: string }
  > = {
    sepia: {
      bg: 'bg-[#f5efe4]',
      text: 'text-[#2d241c]',
      header: 'bg-[#ebe3d5]/95 border-[#decab0] text-[#2d241c]',
      border: 'border-[#decab0]',
      accent: 'bg-[#d49b42] text-neutral-950',
    },
    light: {
      bg: 'bg-[#fbf9f5]',
      text: 'text-[#1c1917]',
      header: 'bg-white/95 border-neutral-200 text-neutral-800',
      border: 'border-neutral-200',
      accent: 'bg-[#d49b42] text-neutral-950',
    },
    dark: {
      bg: 'bg-[#1c1713]',
      text: 'text-[#e6dfd5]',
      header: 'bg-[#241f19]/95 border-neutral-800 text-neutral-200',
      border: 'border-neutral-800',
      accent: 'bg-amber-400 text-neutral-950',
    },
    oled: {
      bg: 'bg-[#000000]',
      text: 'text-[#d4cebe]',
      header: 'bg-[#120f0b]/95 border-neutral-800 text-neutral-300',
      border: 'border-neutral-800',
      accent: 'bg-amber-400 text-neutral-950',
    },
  };

  const fontClasses: Record<FontFamily, string> = {
    serif: 'font-serif leading-[1.8]',
    sans: 'font-sans leading-[1.7]',
    mono: 'font-mono leading-[1.6]',
  };

  const currentTheme = themeStyles[theme];
  const pageText = currentPageData
    ? currentPageData.paragraphs.join('\n\n')
    : book.description || 'Archival record.';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Sample reader: ${book.title}`}
      className={`fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/60 backdrop-blur-md ${
        visible ? 'anim-fade-in' : 'anim-fade-out'
      }`}
    >
      {/* Light dismiss click backdrop */}
      <div className="absolute inset-0" onClick={onClose} />

      {/* Double-Bezel Reader Modal Shell */}
      <div
        ref={modalRef}
        className={`reader-modal-inner relative z-10 w-full max-w-3xl h-[92vh] max-h-[840px] p-1.5 sm:p-2 rounded-[2rem] bg-gradient-to-b from-white/70 to-white/40 ring-1 ring-black/10 shadow-2xl flex flex-col ${
          visible ? 'anim-modal-in' : 'anim-modal-out'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className={`w-full h-full rounded-[calc(2rem-0.375rem)] shadow-[inset_0_1px_1px_rgba(255,255,255,0.08)] flex flex-col overflow-hidden border ${currentTheme.border} ${currentTheme.bg} transition-colors duration-300`}
        >
        {/* Top Control Bar */}
        <header
          className={`flex items-center justify-between px-5 py-3 border-b backdrop-blur-md ${currentTheme.header} transition-colors duration-300`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-1.5 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <BookOpen className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-serif font-semibold truncate tracking-normal">
                {book.title}
              </h2>
              <p className="text-xs opacity-70 truncate font-sans">by {book.author}</p>
            </div>
          </div>

          {/* Reader Preferences & Format Switchers */}
          <div className="flex items-center gap-2 sm:gap-3">
            {/* Format Switchers */}
            <div className="flex items-center gap-1.5">
              {onSwitchTo3D && (
                <button
                  onClick={() => {
                    onClose();
                    onSwitchTo3D(book);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-xs font-semibold text-amber-600 dark:text-amber-400 transition-colors cursor-pointer"
                  title="Open in interactive 3D physical book"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">3D Book</span>
                </button>
              )}
              {onSwitchToPdf && (
                <button
                  onClick={() => {
                    onClose();
                    onSwitchToPdf(book);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-xs font-semibold text-red-600 dark:text-red-400 transition-colors cursor-pointer"
                  title="Open in PDF document format"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">PDF Format</span>
                </button>
              )}
            </div>

            {/* Font Family Selector */}
            <div className="hidden sm:flex items-center bg-black/5 dark:bg-white/5 rounded-lg p-0.5 border border-black/10 dark:border-white/10 text-xs font-semibold">
              {(['serif', 'sans'] as FontFamily[]).map((f) => (
                <button
                  key={f}
                  onClick={() => setFontFamily(f)}
                  className={`px-2.5 py-1 rounded-md capitalize transition-all cursor-pointer ${
                    fontFamily === f
                      ? 'bg-amber-400 text-neutral-950 font-bold shadow-sm'
                      : 'opacity-60 hover:opacity-100'
                  }`}
                >
                  {f === 'serif' ? 'Bookerly' : 'Sans'}
                </button>
              ))}
            </div>

            {/* Theme Selector */}
            <div className="flex items-center bg-black/5 dark:bg-white/5 rounded-lg p-0.5 border border-black/10 dark:border-white/10">
              {(['sepia', 'light', 'dark', 'oled'] as ReaderTheme[]).map((t) => (
                <button
                  key={t}
                  onClick={() => setTheme(t)}
                  className={`w-9 h-9 sm:w-9 sm:h-9 rounded-md text-[10px] sm:text-xs font-bold uppercase flex items-center justify-center transition-all cursor-pointer ${
                    theme === t
                      ? `${currentTheme.accent} shadow-sm scale-105`
                      : 'opacity-60 hover:opacity-100'
                  }`}
                  title={`${t.toUpperCase()} mode`}
                >
                  {t[0]}
                </button>
              ))}
            </div>

            {/* Font Size Adjuster */}
            <div className="flex items-center gap-1 bg-black/5 dark:bg-white/5 rounded-lg px-2 py-1 border border-black/10 dark:border-white/10">
              <button
                onClick={() => setFontSize(Math.max(14, fontSize - 2))}
                className="text-xs font-bold px-1.5 py-0.5 opacity-70 hover:opacity-100 cursor-pointer"
                title="Decrease font size"
              >
                A-
              </button>
              <span className="text-xs font-mono opacity-80 w-5 text-center tabular-nums">
                {fontSize}
              </span>
              <button
                onClick={() => setFontSize(Math.min(24, fontSize + 2))}
                className="text-xs font-bold px-1.5 py-0.5 opacity-70 hover:opacity-100 cursor-pointer"
                title="Increase font size"
              >
                A+
              </button>
            </div>

            {/* Bookmark button */}
            <button
              onClick={handleToggleBookmark}
              className={`p-2 rounded-lg transition-colors cursor-pointer ${
                isBookmarked
                  ? 'text-amber-500 bg-amber-500/15'
                  : 'opacity-60 hover:opacity-100'
              }`}
              title={isBookmarked ? 'Remove bookmark' : 'Bookmark this page'}
              aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark page'}
            >
              <Bookmark
                className="w-4 h-4"
                fill={isBookmarked ? 'currentColor' : 'none'}
              />
            </button>

            {/* Close Button */}
            <button
              onClick={onClose}
              className="p-2 rounded-lg opacity-70 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/10 transition-colors cursor-pointer"
              title="Close sample reader"
              aria-label="Close sample reader"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Content Body */}
        <main className="flex-1 overflow-y-auto px-6 sm:px-16 py-10 select-text">
          <div className="max-w-xl mx-auto space-y-6">
            {/* Chapter Header */}
            <div className="pb-5 border-b border-black/10 dark:border-white/10 text-center space-y-1">
              <span className="text-[11px] uppercase tracking-widest font-mono font-semibold text-amber-600 dark:text-amber-400">
                Sample Chapter
              </span>
              <h3 className="text-xl sm:text-2xl font-serif font-normal tracking-tight">
                {chapterTitle}
              </h3>
            </div>

            {/* Page Paragraphs — keyed by page so the CSS fade runs on each turn */}
            <div
              key={currentPage}
              className={`reader-page-text page-turn-in ${fontClasses[fontFamily]} ${currentTheme.text} space-y-4 text-justify`}
              style={{ fontSize: `${fontSize}px` }}
            >
              {pageText.split('\n\n').map((para: string, i: number) => (
                <p
                  key={i}
                  className={
                    i === 0 && currentPage === 0
                      ? 'first-letter:text-4xl first-letter:font-serif first-letter:font-bold first-letter:mr-2 first-letter:float-left first-letter:leading-none'
                      : 'indent-6 sm:indent-8'
                  }
                >
                  {para}
                </p>
              ))}
            </div>

            {/* End of sample CTA */}
            {totalPages > 1 && currentPage === totalPages - 1 && (
              <div className="mt-12 p-6 rounded-2xl border border-neutral-700/40 bg-black/5 dark:bg-white/5 text-center space-y-3">
                <h4 className="font-serif font-semibold text-lg">
                  {book.gutenbergId
                    ? `Finished the full text of ${book.title}`
                    : `Finished the archival excerpt of ${book.title}`}
                </h4>
                <p className="text-xs opacity-75 max-w-md mx-auto leading-relaxed">
                  Preserved in the public record and cataloged by the Open Library repository. You can add this volume to your personal reading archive or inspect its physical binding in 3D.
                </p>
                <div className="flex items-center justify-center gap-3 pt-1">
                  <button
                    onClick={() => {
                      onAddToShelf?.(book);
                      onClose();
                    }}
                    className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-amber-400 hover:bg-amber-300 text-neutral-950 font-bold text-xs transition-all cursor-pointer shadow-md active:scale-95"
                  >
                    <Bookmark className="w-3.5 h-3.5 fill-current" />
                    <span>Add to Personal Shelf</span>
                  </button>
                  <button
                    onClick={onClose}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-black/10 dark:bg-white/10 hover:bg-black/15 dark:hover:bg-white/15 text-xs font-semibold transition-all cursor-pointer"
                  >
                    <span>Close Reader</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </main>

        {/* Bottom Pagination & Progress Bar */}
        <footer
          className={`flex items-center justify-between px-6 py-3 border-t backdrop-blur-md ${currentTheme.header} transition-colors duration-300`}
        >
          <button
            onClick={handlePrevPage}
            disabled={currentPage === 0}
            className="flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg disabled:opacity-30 hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" /> Previous
          </button>

          {/* Reading progress pill */}
          <div className="flex flex-col items-center gap-1">
            <span className="text-xs font-mono opacity-70 tabular-nums">
              Page {currentPage + 1} of {totalPages} ({progressPercent}%)
            </span>
            <div className="w-36 h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
              <div
                className="h-full bg-amber-400 transition-all duration-300 rounded-full"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          <button
            onClick={handleNextPage}
            disabled={currentPage === totalPages - 1}
            className="flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg disabled:opacity-30 hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
          >
            Next <ChevronRight className="w-4 h-4" />
          </button>
        </footer>
        </div>
      </div>
    </div>
  );
}

export default InstantSampleReader;
