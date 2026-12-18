'use client';

/**
 * The summary card shown while a volume is open in the 3D reader.
 *
 * Summaries are written by NVIDIA NIM (Nemotron 3.5 Lightning) through the
 * /api/summary proxy — six pages at a time, with a running continuation note
 * so later chunks stay consistent with earlier ones. Kitten TTS reads the
 * finished summary aloud on this device.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Sparkles, Square, Volume2, X, Loader2 } from 'lucide-react';
import type { BookItem } from '@/types/book';
import { summarizeChunkStream } from '@/lib/ai/nimSummary';
import { useGutenbergPages } from '@/lib/useGutenbergPages';
import { getKittenVoice } from '@/lib/ai/kittenClient';
import { readSummary, writeSummary } from '@/lib/ai/summaryCache';

interface AISummaryPanelProps {
  book: BookItem;
  onClose: () => void;
}

type Phase = 'idle' | 'preparing' | 'generating' | 'done' | 'error';
type VoiceState = 'idle' | 'preparing' | 'speaking';

const OPENING_PAGES = 2;

export function AISummaryPanel({ book, onClose }: AISummaryPanelProps) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [summary, setSummary] = useState('');
  const [streamingSummary, setStreamingSummary] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [voiceProgress, setVoiceProgress] = useState<{ stage: string; loaded: number; total: number } | null>(null);
  const [ttsStreaming, setTtsStreaming] = useState(false);

  const mounted = useRef(true);
  const abortRef = useRef<AbortController | null>(null);

  const { pages, realPending } = useGutenbergPages(book);
  const totalPages = pages.length;
  const pagesReady =
    !realPending &&
    totalPages >= 2 &&
    pages[0]?.chapterHeading !== 'Loading' &&
    pages[0]?.chapterHeading !== 'Full text unavailable';

  // Load cached summary on book change
  useEffect(() => {
    mounted.current = true;
    const cached = readSummary(book.id);
    // Defer state updates to avoid cascading renders within the effect body.
    const timer = setTimeout(() => {
      if (!mounted.current) return;
      setSummary(cached?.text ?? '');
      setPhase(cached ? 'done' : 'idle');
      setError(null);
      setProgress(null);
      setStreamingSummary('');
      setIsStreaming(false);
    }, 0);

    return () => {
      clearTimeout(timer);
      mounted.current = false;
      abortRef.current?.abort();
      getKittenVoice().stop();
    };
  }, [book.id]);

  // Warm the TTS model once a summary exists so the first Listen isn't a cold start
  useEffect(() => {
    if (phase === 'done' || isStreaming) void getKittenVoice().preload();
  }, [phase, isStreaming]);

  const busy = phase === 'preparing' || phase === 'generating';

  const handleGenerate = useCallback(async () => {
    if (busy) return;

    abortRef.current?.abort();
    getKittenVoice().stop();
    setVoiceState('idle');
    setError(null);
    setProgress(null);
    setSummary('');
    setStreamingSummary('');
    setPhase('preparing');
    setIsStreaming(false);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      if (!pagesReady) throw new Error('The full text is not available for this volume yet.');

      setPhase('generating');
      setIsStreaming(true);

      const opener = pages
        .slice(0, OPENING_PAGES)
        .map((p) => (p.paragraphs ?? []).join(' ').trim())
        .filter(Boolean)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!opener) throw new Error('The full text is not available for this volume yet.');

      // Stream the opening passage live so words appear within ~300 ms.
      const combined = await summarizeChunkStream({
        title: book.title,
        author: book.author,
        chunk: opener.slice(0, 9000),
        priority: 'high',
        signal: controller.signal,
        onDelta: (_delta, accumulated) => {
          if (!mounted.current || controller.signal.aborted) return;
          setStreamingSummary(accumulated);
          setProgress({ done: 1, total: 1 });
        },
      });

      if (!mounted.current || controller.signal.aborted) return;
      if (!combined) throw new Error('The summarizer returned an empty summary. Try again.');

      writeSummary(book.id, combined);
      setSummary(combined);
      setStreamingSummary('');
      setPhase('done');
      setIsStreaming(false);
    } catch (err) {
      if (!mounted.current) return;
      // nimSummary converts AbortError into SummaryApiError, so check the
      // signal directly; handleStopGenerate owns the resulting UI state.
      if (controller.signal.aborted || (err as Error)?.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'The summary could not be generated.');
      setPhase('error');
      setIsStreaming(false);
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      if (mounted.current) setProgress(null);
    }
  }, [book, busy, pages, pagesReady]);

  const handleStopGenerate = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
    setProgress(null);
    if (streamingSummary) {
      setSummary(streamingSummary);
      setStreamingSummary('');
      setPhase('done');
    } else {
      setPhase('idle');
    }
  }, [streamingSummary]);

  const handleVoice = useCallback(async () => {
    const client = getKittenVoice();

    if (voiceState !== 'idle') {
      client.stop();
      setVoiceState('idle');
      setVoiceProgress(null);
      setTtsStreaming(false);
      return;
    }
    const textToSpeak = streamingSummary || summary;
    if (!textToSpeak) return;

    setVoiceProgress(null);
    setVoiceState('preparing');
    setTtsStreaming(true);

    const handle = client.speak(textToSpeak, {
      onProgress: (progress) => {
        if (mounted.current) setVoiceProgress(progress);
      },
      onPlaybackStart: () => {
        if (mounted.current) setVoiceState('speaking');
      },
    });

    try {
      await handle.finished;
    } catch (err) {
      if (mounted.current && (err as Error)?.name !== 'AbortError') {
        setError(err instanceof Error ? err.message : 'The voice could not speak.');
      }
    } finally {
      if (mounted.current) {
        setVoiceState('idle');
        setVoiceProgress(null);
        setTtsStreaming(false);
      }
    }
  }, [summary, streamingSummary, voiceState]);

  const voiceLabel =
    voiceState === 'preparing'
      ? voiceProgress?.stage === 'speak' && voiceProgress.total > 0
        ? `Voicing ${Math.min(voiceProgress.loaded + 1, voiceProgress.total)}/${voiceProgress.total}`
        : 'Preparing voice'
      : voiceState === 'speaking'
        ? 'Stop'
        : 'Listen';

  const displayText = isStreaming && streamingSummary ? streamingSummary : summary;

  return (
    <section
      className="pointer-events-auto flex max-h-[min(70vh,32rem)] w-full flex-col gap-3 overflow-y-auto rounded-2xl editorial-glass border border-neutral-800/70 p-4 shadow-2xl"
      aria-label="Book summary"
    >
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/15 text-amber-700">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h5 className="truncate font-serif text-sm font-medium text-[#2e261a]">
              Summary
            </h5>
            <p className="truncate text-[11px] text-neutral-500">
              {book.title} · {book.author}
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="rounded-lg p-1.5 text-neutral-500 transition-colors hover:bg-black/5 hover:text-[#2e261a] cursor-pointer"
          aria-label="Close summary"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="flex flex-col gap-2" aria-live="polite">
        {phase === 'idle' && !summary && (
          <p className="text-xs leading-relaxed text-neutral-600">
            A real-time summary of the opening spread (pages 1–{OPENING_PAGES}),
            streamed by Nemotron 3.5 Lightning (NVIDIA NIM) and read aloud by Kitten TTS on this device.
          </p>
        )}

        {phase === 'preparing' && (
          <div className="flex items-center gap-2 text-xs text-neutral-600">
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-amber-600 border-t-transparent" />
            Fetching the full text…
          </div>
        )}

        {phase === 'generating' && !displayText && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 text-xs text-neutral-600">
              <span className="h-3 w-3 animate-spin rounded-full border-2 border-amber-600 border-t-transparent" />
              {progress
                ? `Writing the summary (part ${progress.done} of ${progress.total})`
                : 'Writing the summary…'}
            </div>
            <div className="flex flex-col gap-1.5 pt-1">
              <span className="h-2.5 w-full animate-pulse rounded bg-black/10" />
              <span className="h-2.5 w-11/12 animate-pulse rounded bg-black/10" />
              <span className="h-2.5 w-4/5 animate-pulse rounded bg-black/10" />
            </div>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-600/20 bg-red-500/5 px-3 py-2">
            <p className="text-[11px] leading-relaxed text-red-800">{error}</p>
          </div>
        )}

        {displayText && (
          <div className="relative">
            <p className="whitespace-pre-line font-serif text-[13px] leading-relaxed text-[#2e261a]">
              {displayText}
            </p>
            {isStreaming && (
              <div className="absolute bottom-0 right-0 flex items-center gap-1 px-2 py-1 text-[10px] text-amber-700 bg-amber-50/80 rounded-tl-lg">
                <Loader2 className="h-3 w-3 animate-spin" />
                Streaming…
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 border-t border-black/5 pt-2.5">
        {busy ? (
          <button
            onClick={handleStopGenerate}
            className="inline-flex items-center gap-1.5 rounded-xl border border-red-600/30 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-800 transition-all hover:bg-red-500/20 active:scale-95 cursor-pointer"
          >
            <Square className="h-3 w-3" />
            <span>Stop</span>
          </button>
        ) : (
          <button
            onClick={handleGenerate}
            disabled={!pagesReady}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-600/30 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-800 transition-all hover:bg-amber-500/25 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
          >
            {summary ? (
              <RefreshCw className="h-3.5 w-3.5" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span>{summary ? 'Regenerate' : 'Summarize'}</span>
          </button>
        )}

        <button
          onClick={handleVoice}
          disabled={!displayText}
          className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-700/60 bg-black/5 px-3 py-1.5 text-xs font-medium text-neutral-300 transition-all hover:bg-black/10 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
          title={voiceState === 'idle' ? 'Read the summary aloud' : 'Stop the voice'}
        >
          {voiceState === 'idle' ? (
            <Volume2 className="h-3.5 w-3.5 text-amber-700" />
          ) : (
            <Square className="h-3.5 w-3.5 text-amber-700" />
          )}
          <span>{voiceLabel}</span>
          {ttsStreaming && (
            <Loader2 className="h-3 w-3 animate-spin text-amber-700" />
          )}
        </button>
      </div>

      <p className="flex items-center gap-1.5 text-[10px] leading-relaxed text-neutral-500">
        Summary by Nemotron 3.5 Lightning (NVIDIA NIM) · Voice by Kitten TTS.
      </p>
    </section>
  );
}