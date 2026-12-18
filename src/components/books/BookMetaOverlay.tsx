'use client';

import React, { useEffect, useRef, useState } from 'react';
import { BookItem } from '@/types/book';
import { prefetchBookPages } from '@/lib/useGutenbergPages';
import { useEscapeKey, useScrollLock } from '@/lib/ui-hooks';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileText,
  Link2,
  Check,
  Sparkles,
} from 'lucide-react';
import { AISummaryPanel } from '@/components/books/AISummaryPanel';

interface BookMetaOverlayProps {
  activeBook: BookItem;
  booksCount: number;
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
  onOpen3DReader?: (book: BookItem) => void;
  onOpenPdfReader?: (book: BookItem) => void;
}

export function BookMetaOverlay({
  activeBook,
  booksCount,
  activeIndex,
  onActiveIndexChange,
  onOpen3DReader,
  onOpenPdfReader,
}: BookMetaOverlayProps) {
  const [showSummary, setShowSummary] = useState(false);
  const [shareState, setShareState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const shareTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEscapeKey(showSummary, () => setShowSummary(false));
  useScrollLock(showSummary);

  useEffect(() => {
    return () => {
      if (shareTimerRef.current) clearTimeout(shareTimerRef.current);
    };
  }, []);

  const handlePrevBook = () => {
    if (booksCount <= 1) return;
    onActiveIndexChange((activeIndex - 1 + booksCount) % booksCount);
  };

  const handleNextBook = () => {
    if (booksCount <= 1) return;
    onActiveIndexChange((activeIndex + 1) % booksCount);
  };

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
    <>
      <div className="relative pointer-events-auto w-full rounded-2xl editorial-glass border border-neutral-800/70 px-4 py-3 sm:px-5 sm:py-3.5 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Carousel Previous / Active Book Meta / Next */}
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <button
              onClick={handlePrevBook}
              disabled={booksCount <= 1}
              aria-label="Previous volume"
              className="p-2 rounded-xl bg-black/5 hover:bg-black/10 disabled:opacity-30 border border-neutral-700/60 text-neutral-300 hover:text-amber-700 transition-all cursor-pointer shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 min-w-0">
                <h4 className="truncate font-serif text-sm sm:text-base font-medium text-[#2e261a]">
                  {activeBook.title}
                </h4>
                {booksCount > 0 && (
                  <span className="font-mono text-[10px] text-neutral-500 shrink-0 tabular-nums">
                    {activeIndex + 1} / {booksCount}
                  </span>
                )}
              </div>
              <p className="truncate text-xs text-neutral-400 font-sans">
                {activeBook.author}
                {activeBook.publishedYear ? ` (${activeBook.publishedYear})` : ''}
                {activeBook.genre ? ` · ${activeBook.genre}` : ''}
              </p>
            </div>

            <button
              onClick={handleNextBook}
              disabled={booksCount <= 1}
              aria-label="Next volume"
              className="p-2 rounded-xl bg-black/5 hover:bg-black/10 disabled:opacity-30 border border-neutral-700/60 text-neutral-300 hover:text-amber-700 transition-all cursor-pointer shrink-0"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2 shrink-0">
            {onOpen3DReader && (
              <button
                onPointerEnter={() => prefetchBookPages(activeBook)}
                onClick={() => onOpen3DReader(activeBook)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 active:scale-95 text-xs font-bold text-neutral-950 transition-all cursor-pointer shadow-sm"
                title="Open in interactive 3D physical book"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Read 3D</span>
              </button>
            )}

            {onOpenPdfReader && (
              <button
                onPointerEnter={() => prefetchBookPages(activeBook)}
                onClick={() => onOpenPdfReader(activeBook)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/5 hover:bg-black/10 active:scale-95 border border-neutral-700/60 text-xs font-medium text-neutral-300 hover:text-red-700 transition-all cursor-pointer"
                title="Open in PDF Document Format"
              >
                <FileText className="w-3.5 h-3.5 text-red-600" />
                <span className="hidden sm:inline">Read PDF</span>
                <span className="sm:hidden">PDF</span>
              </button>
            )}

            <button
              onClick={() => setShowSummary((open) => !open)}
              aria-expanded={showSummary}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-all active:scale-95 cursor-pointer ${
                showSummary
                  ? 'bg-amber-500/20 border-amber-600/40 text-amber-800'
                  : 'bg-black/5 hover:bg-black/10 border-neutral-700/60 text-neutral-300 hover:text-amber-700'
              }`}
              title="Summarize this book"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-600" />
              <span className="hidden sm:inline">Summary</span>
            </button>

            <button
              onClick={handleShare}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/5 hover:bg-black/10 active:scale-95 border border-neutral-700/60 text-xs font-medium text-neutral-300 hover:text-amber-700 transition-all cursor-pointer"
              title="Copy a link to this book"
              aria-label="Copy a link to this book"
            >
              {shareState === 'copied' ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Link2 className="w-3.5 h-3.5" />
              )}
              <span className="hidden md:inline">
                {shareState === 'copied' ? 'Link copied' : shareState === 'failed' ? 'Copy failed' : 'Share'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Summary modal — fixed overlay so it never clips inside the carousel stage on mobile */}
      {showSummary && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs anim-fade-in"
          onClick={() => setShowSummary(false)}
          role="dialog"
          aria-modal="true"
          aria-label={`Summary for ${activeBook.title}`}
        >
          <div className="w-full max-w-md" onClick={(e) => e.stopPropagation()}>
            <AISummaryPanel key={activeBook.id} book={activeBook} onClose={() => setShowSummary(false)} />
          </div>
        </div>
      )}
    </>
  );
}
