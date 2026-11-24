'use client';

import React, { useState } from 'react';
import { BookItem } from '@/types/book';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Volume2,
  VolumeX,
  X,
  FileText,
  Sparkles,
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
  onClose3DReader?: () => void;
  soundEnabled?: boolean;
  onToggleSound?: () => void;
  currentSpread?: number;
  totalSpreads?: number;
  onNextSpread?: () => void;
  onPrevSpread?: () => void;
}

export function BookMetaOverlay({
  activeBook,
  booksCount,
  activeIndex,
  onActiveIndexChange,
  onOpen3DReader,
  onOpenPdfReader,
  isReadingIn3D = false,
  onClose3DReader,
  soundEnabled = true,
  onToggleSound,
  currentSpread = 0,
  totalSpreads = 1,
  onNextSpread,
  onPrevSpread,
}: BookMetaOverlayProps) {
  const [showSummary, setShowSummary] = useState(false);

  // If in 3D Reading Mode, show the sleek floating Reading Bar
  if (isReadingIn3D) {
    const leftPageNum = currentSpread + 1;
    const rightPageNum = currentSpread + 2;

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
                {activeBook.title}
              </h4>
              <p className="text-xs text-neutral-400 font-sans truncate">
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

            {/* Format Switcher: Jump to PDF Mode */}
            {onOpenPdfReader && (
              <button
                onClick={() => {
                  onClose3DReader?.();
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

        {/* On-device summary drawer */}
        {showSummary && (
          <div className="pointer-events-none absolute right-4 top-20 z-40 w-[min(92vw,25rem)] sm:right-6 sm:top-24">
            <AISummaryPanel book={activeBook} onClose={() => setShowSummary(false)} />
          </div>
        )}

        {/* Bottom Turn Navigation Bar */}
        <div className="pointer-events-auto max-w-lg mx-auto w-full px-5 py-2.5 rounded-full editorial-glass border border-neutral-800/80 shadow-2xl flex items-center justify-between gap-4 text-xs font-mono">
          <button
            onClick={onPrevSpread}
            disabled={currentSpread <= 0}
            className="flex items-center gap-1 text-neutral-300 hover:text-amber-700 disabled:opacity-30 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Prev Spread</span>
          </button>

          <div className="flex items-center gap-2 text-neutral-400">
            <span className="text-amber-700 font-semibold">Pages {leftPageNum}–{rightPageNum}</span>
            <span className="text-neutral-600">/</span>
            <span>{totalSpreads * 2}</span>
          </div>

          <button
            onClick={onNextSpread}
            disabled={currentSpread >= (totalSpreads - 1) * 2}
            className="flex items-center gap-1 text-neutral-300 hover:text-amber-700 disabled:opacity-30 transition-colors cursor-pointer"
          >
            <span className="hidden sm:inline">Next Spread</span>
            <ChevronRight className="w-4 h-4" />
          </button>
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
              className={`h-1 rounded-full transition-all duration-300 cursor-pointer ${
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
