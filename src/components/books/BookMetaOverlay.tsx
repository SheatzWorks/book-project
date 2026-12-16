'use client';

import React, { useEffect, useState, useRef, useCallback } from 'react';
import { BookItem } from '@/types/book';
import { prefetchBookPages, useGutenbergPages } from '@/lib/useGutenbergPages';
import { getKittenVoice } from '@/lib/ai/kittenClient';
import { pageAudio } from '@/lib/reader/pageAudio';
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
  const shareTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  // The volume whose text the voice reads (the one open in 3D when reading).
  const voiceBook = readingBook ?? activeBook;
  const { pages: voicePages } = useGutenbergPages(voiceBook);
  const [voiceState, setVoiceState] = useState<'idle' | 'preparing' | 'speaking' | 'paused'>('idle');
  const voicePosRef = React.useRef(0);
  const voiceStatusRef = React.useRef<'idle' | 'preparing' | 'speaking' | 'paused'>('idle');
  const voiceStepRef = React.useRef(2);
  const voicePagesRef = React.useRef(voicePages);
  const aliveRef = React.useRef(true);

  useEffect(() => {
    voicePagesRef.current = voicePages;
  }, [voicePages]);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      pageAudio.stop();
      pageAudio.setOnEnded(null);
    };
  }, []);

  const voicePosKey = (bookId: string) => `bibliotheca:voice:${bookId}:full:page`;

  const loadVoicePos = useCallback((bookId: string): number => {
    try {
      const raw = window.localStorage.getItem(voicePosKey(bookId));
      const n = raw ? Number(raw) : 0;
      return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    } catch {
      return 0;
    }
  }, []);

  const saveVoicePos = useCallback((bookId: string, pos: number) => {
    try {
      window.localStorage.setItem(voicePosKey(bookId), String(pos));
    } catch {
      // Storage unavailable — the session still resumes in memory.
    }
  }, []);

  const setVoiceStatus = useCallback((s: 'idle' | 'preparing' | 'speaking' | 'paused') => {
    voiceStatusRef.current = s;
    setVoiceState(s);
  }, []);

  const speakVoiceAtRef = React.useRef<(pos: number) => Promise<void>>(async () => {});

  const speakVoiceAt = useCallback(
    async (pos: number) => {
      const pages = voicePagesRef.current;
      // Read both pages of the spread (left + right) as one continuous text.
      const left = pages[pos]?.paragraphs ?? [];
      const right = pages[pos + 1]?.paragraphs ?? [];
      const text = [...left, ...right].join(' ').trim();
      if (!text) {
        // Nothing here — move on so the voice never stalls.
        const next = pos + voiceStepRef.current;
        if (next >= pages.length) {
          setVoiceStatus('idle');
          return;
        }
        voicePosRef.current = next;
        return speakVoiceAtRef.current(next);
      }
      setVoiceStatus('preparing');
      try {
        const samples = await pageAudio.prepare(text, 'expr-voice-3-f', 1.5);
        if (!aliveRef.current || voiceStatusRef.current === 'idle') return;
        if (samples.length === 0) {
          const next = pos + voiceStepRef.current;
          if (next >= pages.length) {
            setVoiceStatus('idle');
            return;
          }
          voicePosRef.current = next;
          return speakVoiceAtRef.current(next);
        }
        setVoiceStatus('speaking');
        await pageAudio.play(samples);
      } catch {
        if (aliveRef.current) setVoiceStatus('idle');
      }
    },
    [setVoiceStatus]
  );

  useEffect(() => {
    speakVoiceAtRef.current = speakVoiceAt;
  }, [speakVoiceAt]);

  // Read the book aloud — windowed (six pages), resumable, auto-advancing.
  const handleReadAloud = useCallback(() => {
    const book = voiceBook;
    if (!book?.gutenbergId) return;
    const pages = voicePagesRef.current;
    if (pages.length === 0) return;

    if (voiceStatusRef.current === 'speaking' || voiceStatusRef.current === 'preparing') {
      // Pause: keep the position so play resumes where it stopped.
      pageAudio.stop();
      pageAudio.setOnEnded(null);
      saveVoicePos(book.id, voicePosRef.current);
      setVoiceStatus('paused');
      return;
    }

    // Play (or resume from the saved position).
    pageAudio.stop();
    const saved = Math.min(loadVoicePos(book.id), pages.length - 1);
    voicePosRef.current = saved;
    setVoiceStatus('preparing');

    pageAudio.setOnEnded(() => {
      if (!aliveRef.current) return;
      if (voiceStatusRef.current !== 'speaking') return;
      const next = voicePosRef.current + voiceStepRef.current;
      const limit = voicePagesRef.current.length;
      if (next >= limit) {
        pageAudio.stop();
        pageAudio.setOnEnded(null);
        saveVoicePos(book.id, 0);
        voicePosRef.current = 0;
        setVoiceStatus('idle');
        return;
      }
      voicePosRef.current = next;
      saveVoicePos(book.id, next);
      // Warm the rest of the six-page window while this spread plays.
      // Each position is a spread (two pages read together), so warm the
      // spread texts at the next positions.
      for (let i = next + voiceStepRef.current; i < Math.min(next + voiceStepRef.current * 6, limit); i += voiceStepRef.current) {
        const left = voicePagesRef.current[i]?.paragraphs ?? [];
        const right = voicePagesRef.current[i + 1]?.paragraphs ?? [];
        const t = [...left, ...right].join(' ').trim();
        if (t) void pageAudio.prepare(t, 'expr-voice-3-f', 1.5).catch(() => undefined);
      }
      void speakVoiceAt(next);
    });

    // Warm the window: present spread first, then the next five spreads.
    for (let i = saved; i < Math.min(saved + voiceStepRef.current * 6, pages.length); i += voiceStepRef.current) {
      const left = pages[i]?.paragraphs ?? [];
      const right = pages[i + 1]?.paragraphs ?? [];
      const t = [...left, ...right].join(' ').trim();
      if (t) void pageAudio.prepare(t, 'expr-voice-3-f', 1.5).catch(() => undefined);
    }
    void speakVoiceAt(saved);
  }, [voiceBook, loadVoicePos, saveVoicePos, setVoiceStatus, speakVoiceAt]);

  const handleNextSpread = useCallback(() => onNextSpread?.(), [onNextSpread]);
  const handlePrevSpread = useCallback(() => onPrevSpread?.(), [onPrevSpread]);
  const handleSearch = useCallback((query: string) => onSearch?.(query), [onSearch]);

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

    // A link back to this volume, and to the page being read.
    const handleShare = async () => {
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
                aria-expanded={voiceState !== 'idle'}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-all active:scale-95 cursor-pointer ${
                  voiceState !== 'idle'
                    ? 'bg-amber-500/20 border-amber-600/40 text-amber-800'
                    : 'bg-black/5 hover:bg-black/10 border-neutral-700/60 text-neutral-300 hover:text-amber-700'
                }`}
                title={voiceState === 'idle' ? 'Read this book aloud (resumes where you left off)' : voiceState === 'paused' ? 'Resume reading aloud' : 'Pause reading aloud'}
              >
                {voiceState === 'idle' ? (
                  <Mic className="w-3.5 h-3.5 text-amber-600" />
                ) : voiceState === 'paused' ? (
                  <Mic className="w-3.5 h-3.5 text-amber-600" />
                ) : (
                  <MicOff className="w-3.5 w-3.5 text-amber-600" />
                )}
                <span className="hidden sm:inline">
                  {voiceState === 'idle' ? 'Read Aloud' : voiceState === 'paused' ? 'Resume' : 'Pause'}
                </span>
              </button>
            )}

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
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
                    searchTimerRef.current = setTimeout(() => onSearch?.(e.target.value), 200);
                  }}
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

        {/* Progress scrubber */}
        <div className="w-full h-1.5 bg-neutral-800/60 rounded-full overflow-hidden cursor-pointer"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const percent = (e.clientX - rect.left) / rect.width;
            const targetSpread = Math.min(totalSpreads - 1, Math.max(0, Math.floor(percent * totalSpreads)));
            onJumpToPage?.(targetSpread * (singlePage ? 1 : 2));
          }}
        >
          <div
            className="h-full bg-amber-500 transition-all duration-100"
            style={{ width: `${Math.min(100, ((currentSpread + 1) / totalSpreads) * 100)}%` }}
          />
        </div>

        {/* Voice progress indicator */}
        {voiceState === 'preparing' && (
          <div className="flex items-center gap-2 text-xs text-neutral-600">
            <Loader2 className="h-3 w-3 animate-spin text-amber-600" />
            Preparing voice…
          </div>
        )}
        {voiceState === 'speaking' && (
          <div className="flex items-center gap-2 text-xs text-neutral-600">
            <span>Speaking…</span>
          </div>
        )}
      </div>
    );
  }

  // Carousel/non-reading mode
  const handleShare = async () => {
    const id = activeBook.gutenbergId ? `pg-${activeBook.gutenbergId}` : activeBook.id;
    const url = new URL(`${window.location.origin}${window.location.pathname}`);
    url.searchParams.set('book', id);
    const href = url.toString();

    let ok = false;
    try {
      await navigator.clipboard.writeText(href);
      ok = true;
    } catch {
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


  return (
    <div className="pointer-events-auto flex max-h-[min(70vh,32rem)] w-full flex-col gap-3 overflow-y-auto rounded-2xl editorial-glass border border-neutral-800/70 p-4 shadow-2xl">
      {/* On-device summary drawer */}
      {showSummary && (
        <div className="pointer-events-none absolute right-4 top-20 z-40 w-[min(92vw,25rem)] sm:right-6 sm:top-24">
          <AISummaryPanel book={activeBook} onClose={() => setShowSummary(false)} />
        </div>
      )}

      {/* Carousel Controls */}
      <div className="flex flex-col gap-3">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/15 text-amber-700">
              <BookOpen className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h4 className="truncate font-serif text-sm font-medium text-[#2e261a]">
                {activeBook.title}
              </h4>
              <p className="truncate text-xs text-neutral-400 font-sans">
                {activeBook.author} {activeBook.publishedYear ? `(${activeBook.publishedYear})` : ''}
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
                onPointerEnter={() => prefetchBookPages(activeBook)}
                onClick={() => {
                  onOpenPdfReader(activeBook);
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
      </div>
    </div>
    );
  }
