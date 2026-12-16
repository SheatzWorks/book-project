'use client';

/**
 * Video-player-style control bar for the standalone reader: transport
 * controls (play/pause/stop, skip), a book-length scrubber, within-page time
 * read-out, pace and voice pickers, and the auto page-turn switch.
 *
 * The within-page progress is polled through `getProgress` on a rAF loop so
 * the bar animates smoothly without re-rendering the whole reader.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Gauge,
  Loader2,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Square,
  Volume2,
} from 'lucide-react';
import { KITTEN_VOICES, type KittenVoice } from '@/lib/ai/kittenVoices';

export type PlayState = 'idle' | 'loading' | 'playing';

export interface PlaybackProgress {
  /** 0..1 inside the page currently being read aloud. */
  pageRatio: number;
  /** Seconds elapsed / estimated total for the current page. */
  elapsedSeconds: number;
  totalSeconds: number;
}

interface PlayerBarProps {
  state: PlayState;
  /** 0-based page at the reader (or being read, while playing). */
  cursor: number;
  totalPages: number;
  autoAdvance: boolean;
  speed: number;
  voice: KittenVoice;
  hasResume: boolean;
  getProgress: () => PlaybackProgress | null;
  onPlayPause: () => void;
  onStop: () => void;
  onPrevPage: () => void;
  onNextPage: () => void;
  onSeekPage: (page: number) => void;
  onSpeedChange: (speed: number) => void;
  onVoiceChange: (voice: KittenVoice) => void;
  onToggleAutoAdvance: () => void;
}

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function PlayerBar({
  state,
  cursor,
  totalPages,
  autoAdvance,
  speed,
  voice,
  hasResume,
  getProgress,
  onPlayPause,
  onStop,
  onPrevPage,
  onNextPage,
  onSeekPage,
  onSpeedChange,
  onVoiceChange,
  onToggleAutoAdvance,
}: PlayerBarProps) {
  const [progress, setProgress] = useState<PlaybackProgress | null>(null);
  const frameRef = useRef(0);

  // Poll the live playback position each frame — cheap, and it keeps the
  // scrubber moving without involving the reader's React state.
  useEffect(() => {
    if (state === 'idle') return;
    let alive = true;
    const tick = () => {
      if (!alive) return;
      setProgress(getProgress());
      frameRef.current = requestAnimationFrame(tick);
    };
    frameRef.current = requestAnimationFrame(tick);
    return () => {
      alive = false;
      cancelAnimationFrame(frameRef.current);
    };
  }, [state, getProgress]);

  // The live read-out derives from the polling state; while idle the last
  // polled value is hidden rather than cleared synchronously in the effect.
  const live = state === 'idle' ? null : progress;
  const pageRatio = live?.pageRatio ?? 0;
  const elapsed = live?.elapsedSeconds ?? 0;
  const total = live?.totalSeconds ?? 0;
  const overall = totalPages > 0 ? ((cursor + pageRatio) / totalPages) * 100 : 0;
  const canTurn = totalPages > 1 && state !== 'loading';

  return (
    <footer
      className="relative z-30 shrink-0 border-t border-white/10 bg-black/70 backdrop-blur-xl text-neutral-200 select-none"
      aria-label="Read-aloud player controls"
    >
      {/* Book-length scrubber */}
      <div className="flex items-center gap-3 px-4 pt-2.5">
        <span className="w-14 text-right font-mono text-[10px] text-neutral-400 tabular-nums">
          {formatTime(elapsed)}
        </span>
        <div className="relative flex-1">
          <div className="h-1 w-full overflow-hidden rounded-full bg-white/15">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-500 to-amber-300 transition-[width] duration-150"
              style={{ width: `${Math.min(100, Math.max(0, overall))}%` }}
            />
          </div>
          <input
            type="range"
            min={0}
            max={Math.max(0, totalPages - 1)}
            step={1}
            value={Math.min(cursor, Math.max(0, totalPages - 1))}
            onChange={(e) => onSeekPage(Number(e.target.value))}
            aria-label="Seek to page"
            className="absolute inset-x-0 -top-2 h-4 w-full cursor-pointer appearance-none bg-transparent [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-amber-300 [&::-webkit-slider-thumb]:shadow"
          />
        </div>
        <span className="w-14 font-mono text-[10px] text-neutral-400 tabular-nums">
          {formatTime(total)}
        </span>
      </div>

      <div className="flex items-center gap-2 px-4 pb-2.5 pt-1.5">
        {/* Left: page counter */}
        <div className="hidden min-w-0 flex-1 items-center gap-2 sm:flex">
          <span className="truncate font-mono text-[11px] text-neutral-400">
            Page {cursor + 1}
            <span className="text-neutral-600"> / {totalPages}</span>
          </span>
          {hasResume && state === 'idle' && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[10px] font-medium text-amber-300">
              <RotateCcw className="h-2.5 w-2.5" /> Resume ready
            </span>
          )}
        </div>

        {/* Center: transport */}
        <div className="flex flex-1 items-center justify-center gap-1.5 sm:flex-none">
          <button
            onClick={onPrevPage}
            disabled={!canTurn || cursor <= 0}
            className="rounded-lg p-2 text-neutral-300 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
            title="Previous page"
            aria-label="Previous page"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <button
            onClick={onStop}
            disabled={state === 'idle' && !hasResume}
            className="rounded-lg p-2 text-neutral-300 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
            title="Stop (clears the resume point)"
            aria-label="Stop read-aloud"
          >
            <Square className="h-3.5 w-3.5" />
          </button>

          <button
            onClick={onPlayPause}
            disabled={totalPages < 2}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-amber-400 text-neutral-950 shadow-lg shadow-amber-500/25 transition-all hover:bg-amber-300 active:scale-95 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            title={state === 'playing' ? 'Pause (resumes here later)' : state === 'loading' ? 'Synthesizing…' : hasResume ? 'Resume reading aloud' : 'Read this page aloud'}
            aria-label={state === 'playing' ? 'Pause read-aloud' : 'Start read-aloud'}
          >
            {state === 'loading' ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : state === 'playing' ? (
              <Pause className="h-5 w-5" />
            ) : (
              <Play className="ml-0.5 h-5 w-5" />
            )}
          </button>

          <button
            onClick={onNextPage}
            disabled={!canTurn || cursor >= totalPages - 1}
            className="rounded-lg p-2 text-neutral-300 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
            title="Next page"
            aria-label="Next page"
          >
            <ChevronRight className="h-4 w-4" />
          </button>

          <button
            onClick={onToggleAutoAdvance}
            className={`ml-1 flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors cursor-pointer border ${
              autoAdvance
                ? 'border-amber-400/40 bg-amber-400/15 text-amber-300'
                : 'border-white/10 bg-white/5 text-neutral-400 hover:text-neutral-200'
            }`}
            title="When the voice finishes a page, turn the page and keep reading"
            aria-pressed={autoAdvance}
          >
            <Repeat className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Auto-turn</span>
          </button>
        </div>

        {/* Right: pace + voice */}
        <div className="flex flex-1 items-center justify-end gap-2">
          <label className="hidden md:flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-[11px] text-neutral-300">
            <Gauge className="h-3.5 w-3.5 text-amber-400" />
            <select
              value={speed}
              onChange={(e) => onSpeedChange(Number(e.target.value))}
              aria-label="Voice speed"
              className="cursor-pointer bg-transparent font-mono text-[11px] text-neutral-200 focus:outline-none [&>option]:bg-neutral-900"
            >
              {SPEEDS.map((s) => (
                <option key={s} value={s}>
                  {s}×
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-[11px] text-neutral-300">
            <Volume2 className="h-3.5 w-3.5 text-amber-400" />
            <select
              value={voice}
              onChange={(e) => onVoiceChange(e.target.value as KittenVoice)}
              aria-label="Voice"
              className="max-w-[110px] cursor-pointer bg-transparent font-mono text-[11px] text-neutral-200 focus:outline-none [&>option]:bg-neutral-900"
            >
              {KITTEN_VOICES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
    </footer>
  );
}
