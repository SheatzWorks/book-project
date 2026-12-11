'use client';

import React, { useEffect, useState, useRef, useCallback } from 'react';
import { BookItem } from '@/types/book';
import { prefetchBookPages } from '@/lib/useGutenbergPages';
import { getKittenVoice } from '@/lib/ai/kittenClient';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Volume2,
  VolumeX,
  X,
  FileText,
  List,
  Link2,
  Check,
  Search,
  Sparkles,
  Mic,
  MicOff,
  Loader2,
} from 'lucide-react';
import { AISummaryPanel } from '@/components/books/AISummaryPanel';

interface BookMetaOverlayProps {
  activeBook: BookItem;
  booksCount: number;
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
  onQuickReadSample?: (book: BookItem) => void;
  onOpen3DReader?: (book: BookItem) => void;
  onOpenPdfReader?: (book: BookItem) => void;
  isReadingIn3D?: boolean;
  /** The volume actually open in the 3D reader (may differ from activeBook). */
  readingBook?: BookItem | null;
  onClose3DReader?: () => void;
  soundEnabled?: boolean;
  onToggleSound?: () => void;
  currentSpread?: number;
  totalSpreads?: number;
  /** Narrow stage reading one page at a time — the counter names one page. */
  singlePage?: boolean;
  /** Chapter starts reported by the open volume (page index of each heading). */
  chapters?: { title: string; page: number }[];
  /** Jump to an absolute page index (0-based). */
  onJumpToPage?: (page: number) => void;
  onNextSpread?: () => void;
  onPrevSpread?: () => void;
  /** Search across the open volume's text. */
  onSearch?: (query: string) => void;
  /** Matches for the last search (page index + surrounding text). */
  searchResults?: { page: number; snippet: string }[];
}

export function BookMetaOverlay({
  activeBook,
  booksCount,
  activeIndex,
  onActiveIndexChange,
  onOpen3DReader,
  onOpenPdfReader,
  isReadingIn3D = false,
  readingBook = null,
  onClose3DReader,
  soundEnabled = true,
  onToggleSound,
  currentSpread = 0,
  totalSpreads = 1,
  singlePage = false,
  chapters = [],
  onJumpToPage,
  onNextSpread,
  onPrevSpread,
  onSearch,
  searchResults = [],
}: BookMetaOverlayProps) {
  // Contents drawer (only inside reading mode, but the hook must run every
  // render — so it lives above the early return).
  const [showContents, setShowContents] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [shareState, setShareState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [ttsState, setTtsState] = useState<'idle' | 'preparing' | 'speaking'>('idle');
  const [ttsProgress, setTtsProgress] = useState<{ stage: string; loaded: number; total: number } | null>(null);
  const shareTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const ttsAbortRef = React.useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      if (shareTimerRef.current) clearTimeout(shareTimerRef.current);
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    },
    []
  );

  // If in 3D Reading Mode, show the sleek floating Reading Bar
  if (isReadingIn3D) {
    // The carousel can drift onto another volume (auto-rotate) while a book is
    // open — the reading bar and the PDF switch must always name the book on
    // the stand, not whatever the ring settled on.
    const openBook = readingBook ?? activeBook;
    // `totalSpreads` carries the exact page count, so the counter never shows
    // a page that doesn't exist (odd-length books used to round up).
    const totalPages = Math.max(1, totalSpreads);
    const pageLabel = singlePage
      ? `Page ${currentSpread + 1} / ${totalPages}`
      : `Pages ${currentSpread + 1}–${Math.min(currentSpread + 2, totalPages)} / ${totalPages}`;
    const isAtEnd = singlePage
      ? currentSpread >= totalPages - 1
      : currentSpread >= totalPages - 2;

    // Read aloud full book (streams from current page)
    const handleReadAloud = useCallback(async () => {
      const client = getKittenVoice();
      const openBook = readingBook ?? activeBook;
      
      if (ttsState !== 'idle') {
        client.stop();
        setTtsState('idle');
        setTtsProgress(null);
        return;
      }
      
      if (!openBook.gutenbergId) return;
      
      try {
        const response = await fetch(`/api/gutenberg?id=${openBook.gutenbergId}`);
        const data = await response.json();
        if (!data.text) throw new Error('Could not fetch full text');
        
        const fullText = data.text;
        // Find current page position in text
        const pages = fullText.split('\n\n'); // rough split
        const currentPageText = pages.slice(currentSpread).join('\n\n');
        
        setTtsProgress(null);
        setTtsState('preparing');
        
        const abortController = new AbortController();
        ttsAbortRef.current = abortController;
        
        const handle = client.speakStream(currentPageText, {
          onProgress: (progress) => {
            setTtsProgress(progress);
          },
          onPlaybackStart: () => {
            setTtsState('speaking');
          },
        });
        
        try {
          await handle.finished;
        } catch (err) {
          if ((err as Error)?.name !== 'AbortError') {
            console.error('TTS error:', err);
          }
        } finally {
          setTtsState('idle');
          setTtsProgress(null);
        }
      } catch (err) {
        console.error('Read aloud error:', err);
        setTtsState('idle');
        setTtsProgress(null);
      }
    }, [activeBook, readingBook, currentSpread, ttsState]);
      const id = openBook.gutenbergId ? `pg-${openBook.gutenbergId}` : openBook.id;
      const url = new URL(`${window.location.origin}${window.location.pathname}`);
      url.searchParams.set('book', id);
      if (currentSpread > 0) url.searchParams.set('page', String(currentSpread + 1));
      const href = url.toString();

      let ok = false;
      try {
        await navigator.clipboard.writeText(href);
        ok = true;
      } catch {
        // Older browsers / non-secure contexts have no async clipboard.
        try {
          const area = document.createElement('textarea');
          area.value = href;
          area.style.position = 'fixed';
          area.style.opacity = '0';
          document.body.appendChild(area);
          area.select();
          ok = document.execCommand('copy');
          document.body.removeChild(area);
        } catch {
          ok = false;
        }
      }

      setShareState(ok ? 'copied' : 'failed');
      if (shareTimerRef.current) clearTimeout(shareTimerRef.current);
      shareTimerRef.current = setTimeout(() => setShareState('idle'), 2000);
    };

    // Search runs on the already-paginated text, so it never waits on a fetch;
    // typing is debounced to keep long volumes smooth.
    const handleQueryChange = (value: string) => {
      setSearchQuery(value);
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
      searchTimerRef.current = setTimeout(() => onSearch?.(value), 200);
    };

    return (
      <div className="absolute inset-0 pointer-events-none z-30 flex flex-col justify-between p-4 sm:p-6">
        {/* Top Reading Header Bar */}
        <div className="pointer-events-auto flex items-center justify-between max-w-4xl mx-auto w-full px-5 py-3 rounded-2xl editorial-glass border border-neutral-800/80 shadow-2xl">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-700 shrink-0">
              <BookOpen className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h4 className="text-sm font-serif font-medium text-[#2e261a] tracking-normal truncate">
                {openBook.title}
              </h4>
              <p className="text-xs text-neutral-400 font-sans truncate">
                {openBook.author} {openBook.publishedYear ? `(${openBook.publishedYear})` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* On-device summary + spoken reading */}
            <button
              onClick={() => setShowSummary((open) => !open)}
              aria-expanded={showSummary}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-all active:scale-95 cursor-pointer ${
                showSummary
                  ? 'bg-amber-500/20 border-amber-600/40 text-amber-800'
                  : 'bg-black/5 hover:bg-black/10 border-neutral-700/60 text-neutral-300 hover:text-amber-700'
              }`}
              title="Summarize this book on this device"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-600" />
              <span className="hidden sm:inline">Summary</span>
            </button>

            {/* Read aloud full book */}
            {readingBook?.gutenbergId && (
              <button
                onClick={handleReadAloud}
                aria-expanded={ttsState !== 'idle'}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-all active:scale-95 cursor-pointer ${
                  ttsState !== 'idle'
                    ? 'bg-amber-500/20 border-amber-600/40 text-amber-800'
                    : 'bg-black/5 hover:bg-black/10 border-neutral-700/60 text-neutral-300 hover:text-amber-700'
                }`}
                title={ttsState === 'idle' ? 'Read this book aloud (streams from current page)' : 'Stop reading aloud'}
              >
                {ttsState === 'idle' ? (
                  <Mic className="w-3.5 h-3.5 text-amber-600" />
                ) : (
                  <MicOff className="w-3.5 w-3.5 text-amber-600" />
                )}
                <span className="hidden sm:inline">
                  {ttsState === 'idle' ? 'Read Aloud' : 'Stop'}
                </span>
              </button>
            }

            {/* Copyable link back to this volume and page */}
            <button
              onClick={handleShare}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/5 hover:bg-black/10 active:scale-95 border border-neutral-700/60 text-xs font-medium text-neutral-300 hover:text-amber-700 transition-all cursor-pointer"
              title="Copy a link to this book and page"
              aria-label="Copy a link to this book and page"
            >
              {shareState === 'copied' ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Link2 className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">
                {shareState === 'copied' ? 'Link copied' : shareState === 'failed' ? 'Copy failed' : 'Share'}
              </span>
            </button>

            {/* Format Switcher: Jump to PDF Mode */}
            {onOpenPdfReader && (
              <button
                onPointerEnter={() => prefetchBookPages(openBook)}
                onClick={() => {
                  onClose3DReader?.();
                  onOpenPdfReader(openBook);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/5 hover:bg-black/10 active:scale-95 border border-neutral-700/60 text-xs font-medium text-neutral-300 hover:text-red-700 transition-all cursor-pointer"
                title="Switch to PDF Document Format"
              >
                <FileText className="w-3.5 h-3.5 text-red-600" />
                <span className="hidden sm:inline">Switch to PDF</span>
                <span className="sm:hidden">PDF</span>
              </button>
            )}

            {onToggleSound && (
              <button
                onClick={onToggleSound}
                className="p-2 rounded-xl bg-black/5 hover:bg-black/10 active:scale-95 border border-neutral-700/60 text-neutral-300 transition-all cursor-pointer"
                title={soundEnabled ? 'Mute page turn acoustics' : 'Enable page turn acoustics'}
                aria-label={soundEnabled ? 'Mute page turn acoustics' : 'Enable page turn acoustics'}
              >
                {soundEnabled ? <Volume2 className="w-4 h-4 text-amber-700" /> : <VolumeX className="w-4 h-4 text-neutral-500" />}
              </button>
            )}

            <button
              onClick={onClose3DReader}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-neutral-800/80 hover:bg-neutral-700 active:scale-95 text-xs font-semibold text-neutral-200 transition-all cursor-pointer border border-neutral-700/60"
            >
              <X className="w-3.5 h-3.5" />
              <span>Return</span>
            </button>
          </div>
        </div>

        {/* On-device summary drawer */}
        {showSummary && (
          <div className="pointer-events-none absolute right-4 top-20 z-40 w-[min(92vw,25rem)] sm:right-6 sm:top-24">
            <AISummaryPanel book={openBook} onClose={() => setShowSummary(false)} />
          </div>
        )}

        {/* Bottom Navigation: chapter contents, progress scrubber, page counter */}
        <div className="pointer-events-auto max-w-xl mx-auto w-full flex flex-col gap-2">
          {showContents && chapters.length > 0 && (
            <div className="max-h-56 overflow-y-auto rounded-2xl editorial-glass border border-neutral-800/80 shadow-2xl px-2 py-2 flex flex-col gap-0.5">
              <div className="px-3 pb-1.5 pt-0.5 text-[10px] font-mono uppercase tracking-wider text-neutral-500">
                Contents • {chapters.length} entries
              </div>
              {chapters.map((chapter) => {
                const isCurrent =
                  chapter.page <= currentSpread &&
                  !chapters.some((c) => c.page > chapter.page && c.page <= currentSpread);
                return (
                  <button
                    key={`${chapter.page}-${chapter.title}`}
                    onClick={() => {
                      onJumpToPage?.(chapter.page);
                      setShowContents(false);
                    }}
                    aria-current={isCurrent ? 'true' : undefined}
                    className={`w-full flex items-baseline justify-between gap-3 px-3 py-1.5 rounded-lg text-left text-xs transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-amber-500/15 text-amber-700 font-semibold'
                        : 'text-neutral-300 hover:bg-black/5 hover:text-amber-700'
                    }`}
                  >
                    <span className="truncate font-serif">{chapter.title}</span>
                    <span className="font-mono text-[10px] text-neutral-500 shrink-0">
                      {chapter.page + 1}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {showSearch && onSearch && (
            <div className="max-h-64 overflow-y-auto rounded-2xl editorial-glass border border-neutral-800/80 shadow-2xl px-3 py-3 flex flex-col gap-1.5">
              <div className="flex items-center gap-2 pb-0.5">
                <Search className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                <input
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => handleQueryChange(e.target.value)}
                  placeholder="Search inside this book…"
                  aria-label="Search inside this book"
                  className="flex-1 min-w-0 bg-transparent text-xs font-serif text-[#2e261a] placeholder:text-neutral-500 outline-none"
                />
                <span className="font-mono text-[10px] text-neutral-500 shrink-0">
                  {searchQuery.trim().length < 2
                    ? ''
                    : `${searchResults.length}${searchResults.length >= 80 ? '+' : ''} found`}
                </span>
              </div>

              {searchQuery.trim().length >= 2 && searchResults.length === 0 && (
                <p className="px-1 py-1 text-[11px] text-neutral-500">
                  No matches in this volume.
                </p>
              )}

              {searchResults.map((result) => (
                <button
                  key={result.page}
                  onClick={() => {
                    onJumpToPage?.(result.page);
                    setShowSearch(false);
                  }}
                  className="w-full flex items-baseline gap-2 px-2 py-1.5 rounded-lg text-left hover:bg-black/5 transition-colors cursor-pointer"
                >
                  <span className="font-mono text-[10px] text-amber-700 shrink-0 w-14">
                    p. {result.page + 1}
                  </span>
                  <span className="truncate font-serif text-xs text-neutral-300">
                    {result.snippet}
                  </span>
                </button>
              ))}
            </div>
          )}

          <div className="px-4 py-2 rounded-full editorial-glass border border-neutral-800/80 shadow-2xl flex items-center gap-3 text-xs font-mono">
            <button
              onClick={onPrevSpread}
              disabled={currentSpread <= 0}
              aria-label="Previous page"
              className="p-1 text-neutral-300 hover:text-amber-700 disabled:opacity-30 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <input
              type="range"
              min={0}
              max={Math.max(1, totalPages - 1)}
              step={singlePage ? 1 : 2}
              value={Math.min(currentSpread, Math.max(0, totalPages - 1))}
              onChange={(e) => onJumpToPage?.(Number(e.target.value))}
              aria-label="Reading progress"
              className="flex-1 h-1 accent-amber-600 cursor-pointer bg-neutral-700/40 rounded-full"
            />

            <button
              onClick={onNextSpread}
              disabled={isAtEnd}
              aria-label="Next page"
              className="p-1 text-neutral-300 hover:text-amber-700 disabled:opacity-30 transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center justify-between px-4 text-[11px] font-mono">
            <span className="text-amber-700 font-semibold">{pageLabel}</span>
            <div className="flex items-center gap-3">
              {onSearch && (
                <button
                  onClick={() => {
                    setShowSearch((open) => !open);
                    setShowContents(false);
                  }}
                  aria-expanded={showSearch}
                  className="inline-flex items-center gap-1 text-neutral-400 hover:text-amber-700 transition-colors cursor-pointer"
                >
                  <Search className="w-3 h-3" />
                  <span>Search</span>
                </button>
              )}
              {chapters.length > 0 && onJumpToPage && (
                <button
                  onClick={() => {
                    setShowContents((open) => !open);
                    setShowSearch(false);
                  }}
                  aria-expanded={showContents}
                  className="inline-flex items-center gap-1 text-neutral-400 hover:text-amber-700 transition-colors cursor-pointer"
                >
                  <List className="w-3 h-3" />
                  <span>{showContents ? 'Hide contents' : `Contents (${chapters.length})`}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="absolute inset-0 pointer-events-none z-20 flex flex-col justify-between">
      {/* Floating Side Chevron Controls for Navigation */}
      <div className="pointer-events-none absolute inset-y-0 inset-x-2 sm:inset-x-6 flex items-center justify-between">
        <button
          onClick={() => onActiveIndexChange(((activeIndex - 1) % booksCount + booksCount) % booksCount)}
          className="pointer-events-auto p-2.5 sm:p-3 rounded-full bg-neutral-900/70 hover:bg-neutral-800/90 active:scale-95 text-neutral-400 hover:text-amber-200 transition-all duration-200 cursor-pointer border border-white/5 backdrop-blur-md shadow-lg group"
          aria-label="Previous Book"
        >
          <ChevronLeft className="w-5 h-5 group-hover:-translate-x-0.5 transition-transform" />
        </button>

        <button
          onClick={() => onActiveIndexChange((activeIndex + 1) % booksCount)}
          className="pointer-events-auto p-2.5 sm:p-3 rounded-full bg-neutral-900/70 hover:bg-neutral-800/90 active:scale-95 text-neutral-400 hover:text-amber-200 transition-all duration-200 cursor-pointer border border-white/5 backdrop-blur-md shadow-lg group"
          aria-label="Next Book"
        >
          <ChevronRight className="w-5 h-5 group-hover:translate-x-0.5 transition-transform" />
        </button>
      </div>

      <div className="flex-1" />

      {/* Minimalist Archival Status Bar with 3D & PDF Dual Formats */}
      <div className="pointer-events-auto w-full px-4 pb-3 flex flex-col items-center gap-2 select-none">
        <div className="inline-flex items-center gap-2 sm:gap-3 px-4 py-2 rounded-full editorial-glass-subtle border border-neutral-800/70 backdrop-blur-xl shadow-xl transition-all duration-300">
          <button
            onClick={() => onOpen3DReader?.(activeBook)}
            className="flex items-center gap-2 text-xs font-serif text-[#2e261a] hover:text-amber-700 transition-colors cursor-pointer"
          >
            <span className="font-semibold text-amber-800">{activeBook.title}</span>
            <span className="text-neutral-500 font-sans hidden sm:inline">by {activeBook.author}</span>
            {activeBook.publishedYear && (
              <span className="text-[11px] font-mono text-neutral-500 hidden md:inline">({activeBook.publishedYear})</span>
            )}
          </button>

          <span className="w-1 h-1 rounded-full bg-neutral-600" />

          {/* Format 1: 3D Volume */}
          <button
            onPointerEnter={() => prefetchBookPages(activeBook)}
            onClick={() => onOpen3DReader?.(activeBook)}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 hover:bg-amber-500/25 border border-amber-600/30 text-[11px] font-medium text-amber-700 transition-all cursor-pointer"
            title="Read in interactive 3D book format"
          >
            <BookOpen className="w-3 h-3" />
            <span>Open in 3D</span>
          </button>

          {/* Format 2: PDF Document */}
          {onOpenPdfReader && (
            <button
              onClick={() => onOpenPdfReader(activeBook)}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-[11px] font-medium text-red-700 transition-all cursor-pointer"
              title="Read in PDF document format"
            >
              <FileText className="w-3 h-3 text-red-600" />
              <span>Read PDF</span>
            </button>
          )}
        </div>

        {/* Minimal pagination dots */}
        <div className="flex items-center gap-1.5 opacity-60 hover:opacity-100 transition-opacity">
          {Array.from({ length: Math.min(booksCount, 16) }).map((_, i) => (
            <button
              key={i}
              onClick={() => onActiveIndexChange(i)}
              className={`h-2.5 rounded-full transition-all duration-300 cursor-pointer ${
                i === activeIndex
                  ? 'w-5 bg-amber-400'
                  : 'w-1.5 bg-neutral-700 hover:bg-neutral-500'
              }`}
              aria-label={`Jump to volume ${i + 1}`}
              aria-current={i === activeIndex ? 'true' : undefined}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
