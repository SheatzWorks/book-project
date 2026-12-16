'use client';

/**
 * The reader's summary sidebar: a clean, independently scrollable column of
 * block summaries that grows with the book. It NEVER overlays the book — it
 * is a flex sibling that narrows the stage — and it never resets: finished
 * blocks persist and the engine keeps filling the rest in the background.
 */

import React from 'react';
import { BookMarked, ChevronRight, Loader2, RefreshCw, Sparkles, Square, Volume2, X } from 'lucide-react';
import type { BookItem } from '@/types/book';
import type { BlockSummary } from '@/lib/reader/blockSummaries';

export type SummaryVoiceState = 'idle' | 'speaking';

interface SummarySidebarProps {
  book: BookItem;
  blocks: BlockSummary[];
  error: string | null;
  download: { loaded: number; total: number } | null;
  progress: { done: number; total: number };
  cursor: number;
  voiceState: SummaryVoiceState;
  onListenSummaries: () => void;
  onRegenerate: () => void;
  onJumpToPage: (page: number) => void;
  onClose: () => void;
}

function statusBadge(status: BlockSummary['status']): React.ReactNode {
  switch (status) {
    case 'writing':
      return (
        <span className="inline-flex items-center gap-1 text-[10px] font-mono text-amber-400">
          <Loader2 className="h-2.5 w-2.5 animate-spin" /> writing
        </span>
      );
    case 'queued':
      return <span className="text-[10px] font-mono text-neutral-600">queued</span>;
    case 'error':
      return <span className="text-[10px] font-mono text-red-400">failed</span>;
    default:
      return null;
  }
}

export function SummarySidebar({
  book,
  blocks,
  error,
  download,
  progress,
  cursor,
  voiceState,
  onListenSummaries,
  onRegenerate,
  onJumpToPage,
  onClose,
}: SummarySidebarProps) {
  const downloadPercent =
    download && download.total > 0
      ? Math.min(100, Math.round((download.loaded / download.total) * 100))
      : null;

  return (
    <aside
      className="flex w-full max-w-full shrink-0 flex-col border-l border-white/10 bg-[#181512] text-neutral-300 md:w-[340px]"
      aria-label="On-device book summary"
    >
      {/* Header */}
      <header className="shrink-0 border-b border-white/10 px-4 py-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/15 text-amber-400">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h4 className="truncate font-serif text-sm font-medium text-neutral-100">
                Story so far
              </h4>
              <p className="truncate text-[11px] text-neutral-500">
                {progress.done} of {progress.total} sections written on-device
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-neutral-500 transition-colors hover:bg-white/10 hover:text-neutral-200 cursor-pointer"
            aria-label="Close summary sidebar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {downloadPercent !== null && (
          <div className="mt-2.5">
            <p className="text-[10px] font-mono text-neutral-500">
              Downloading the summary model (one time) — {downloadPercent}%
            </p>
            <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-amber-500 transition-[width] duration-300"
                style={{ width: `${downloadPercent}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <p className="mt-2 rounded-lg border border-red-500/20 bg-red-500/10 px-2.5 py-1.5 text-[11px] leading-relaxed text-red-300">
            {error}
          </p>
        )}

        <div className="mt-3 flex items-center gap-2">
          <button
            onClick={onListenSummaries}
            disabled={progress.done === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-300 transition-all hover:bg-amber-500/25 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            title="Listen to every finished section"
          >
            {voiceState === 'speaking' ? (
              <Square className="h-3.5 w-3.5" />
            ) : (
              <Volume2 className="h-3.5 w-3.5" />
            )}
            {voiceState === 'speaking' ? 'Stop' : 'Listen'}
          </button>
          <button
            onClick={onRegenerate}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-neutral-300 transition-all hover:bg-white/10 active:scale-95 cursor-pointer"
            title="Discard every section and start over"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Regenerate
          </button>
        </div>
      </header>

      {/* Scrollable block list — the sidebar scrolls, the book never moves */}
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {blocks.length === 0 ? (
          <p className="px-1 text-xs leading-relaxed text-neutral-500">
            The volume is still being paginated — sections appear the moment the
            full text is on the device.
          </p>
        ) : (
          <ol className="flex flex-col gap-2.5">
            {blocks.map((block) => {
              const active = cursor >= block.startPage && cursor < block.endPage;
              const pagesLabel =
                block.endPage - block.startPage === 1
                  ? `Page ${block.startPage + 1}`
                  : `Pages ${block.startPage + 1}–${block.endPage}`;
              return (
                <li key={block.index}>
                  <button
                    onClick={() => onJumpToPage(block.startPage)}
                    className={`w-full rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-amber-500/40 bg-amber-500/10'
                        : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'
                    }`}
                    title={`Jump to page ${block.startPage + 1}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        <BookMarked
                          className={`h-3 w-3 shrink-0 ${active ? 'text-amber-400' : 'text-neutral-500'}`}
                        />
                        <span
                          className={`truncate font-serif text-xs ${active ? 'text-amber-200' : 'text-neutral-300'}`}
                        >
                          {block.heading || pagesLabel}
                        </span>
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1.5">
                        {statusBadge(block.status)}
                        <ChevronRight className="h-3 w-3 text-neutral-600" />
                      </span>
                    </div>
                    {block.text ? (
                      <p className="mt-1.5 whitespace-pre-line font-serif text-[12px] leading-relaxed text-neutral-400">
                        {block.text}
                      </p>
                    ) : block.status === 'writing' ? (
                      <div className="mt-2 flex flex-col gap-1">
                        <span className="h-2 w-full animate-pulse rounded bg-white/10" />
                        <span className="h-2 w-4/5 animate-pulse rounded bg-white/10" />
                      </div>
                    ) : (
                      <p className="mt-1 font-mono text-[10px] text-neutral-600">{pagesLabel}</p>
                    )}
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </div>

      <footer className="shrink-0 border-t border-white/10 px-4 py-2.5">
        <p className="text-[10px] leading-relaxed text-neutral-500">
          {book.title} · Written locally by Falconsai T5, spoken by Kitten TTS.
          Nothing leaves this device.
        </p>
      </footer>
    </aside>
  );
}
