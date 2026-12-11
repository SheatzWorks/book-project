'use client';

/**
 * The on-device summary card shown while a volume is open in the 3D reader.
 *
 * Two models are local: Falconsai T5 (39 MB) writes the summary, Kitten TTS
 * reads it aloud. The first run downloads the weights once; later runs are
 * instant and work offline.
 *
 * Streaming: summary appears chunk-by-chunk as the model generates it.
 * TTS streaming: audio plays as soon as each chunk is synthesized.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Sparkles, Square, Volume2, X, Loader2 } from 'lucide-react';
import type { BookItem } from '@/types/book';
import { summarizeBook, summarizeBookStream } from '@/lib/ai/summarizerClient';
import { SUMMARIZER_LABEL, SUMMARIZER_SIZE, type SummarizerProgressEvent } from '@/lib/ai/summarizerCore';
import { getKittenVoice } from '@/lib/ai/kittenClient';
import { readSummary, writeSummary } from '@/lib/ai/summaryCache';
import { fetchGutenbergText } from '@/lib/gutenberg';

interface AISummaryPanelProps {
  book: BookItem;
  onClose: () => void;
}

type Phase = 'idle' | 'preparing' | 'generating' | 'done' | 'error';
type VoiceState = 'idle' | 'preparing' | 'speaking';

export function AISummaryPanel({ book, onClose }: AISummaryPanelProps) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [summary, setSummary] = useState('');
  const [streamingSummary, setStreamingSummary] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [download, setDownload] = useState<{ label: string; percent: number | null } | null>(null);
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [voiceProgress, setVoiceProgress] = useState<{ stage: string; loaded: number; total: number } | null>(null);
  const [ttsStreaming, setTtsStreaming] = useState(false);

  const mounted = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const streamingAbortRef = useRef<AbortController | null>(null);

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
      setDownload(null);
      setStreamingSummary('');
      setIsStreaming(false);
    }, 0);

    return () => {
      clearTimeout(timer);
      mounted.current = false;
      abortRef.current?.abort();
      streamingAbortRef.current?.abort();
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
    const controller = new AbortController();
    abortRef.current = controller;

    streamingAbortRef.current?.abort();
    const streamController = new AbortController();
    streamingAbortRef.current = streamController;

    getKittenVoice().stop();
    setVoiceState('idle');
    setError(null);
    setDownload(null);
    setSummary('');
    setStreamingSummary('');
    setPhase('preparing');
    setIsStreaming(false);

    try {
      // Every book has a Gutenberg id → fetch full text
      const raw = await fetchGutenbergText(book.gutenbergId!);
      if (!mounted.current) return;
      if (!raw) throw new Error('The full text could not be downloaded.');

      setPhase('generating');
      setIsStreaming(true);

      // Streaming summary generation
      let finalSummary = '';
      for await (const partial of summarizeBookStream(
        { title: book.title, author: book.author, excerpt: raw },
        (progress) => {
          if (!mounted.current) return;
          if (progress.stage === 'download') {
            setDownload({
              label: 'Downloading the on-device model (one time)',
              percent:
                progress.total > 0
                  ? Math.min(100, Math.round((progress.loaded / progress.total) * 100))
                  : null,
            });
          } else {
            setDownload({
              label:
                progress.total > 0
                  ? `Writing the summary (passage ${Math.min(progress.loaded + 1, progress.total)} of ${progress.total})`
                  : 'Writing the summary on this device…',
              percent: null,
            });
          }
        },
        (event) => {
          if (!mounted.current) return;
          setStreamingSummary(event.cumulativeText);
        },
        streamController.signal
      )) {
        finalSummary = partial;
      }

      if (!mounted.current) return;
      if (!finalSummary) throw new Error('The model returned an empty summary. Try again.');

      writeSummary(book.id, finalSummary);
      setSummary(finalSummary);
      setStreamingSummary('');
      setPhase('done');
      setIsStreaming(false);
    } catch (err) {
      if (!mounted.current) return;
      if ((err as Error)?.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'The summary could not be generated.');
      setPhase('error');
      setIsStreaming(false);
    } finally {
      if (mounted.current) setDownload(null);
    }
  }, [book, busy]);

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

    const handle = client.speakStream(textToSpeak, {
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

  const downloadDetail = download?.percent != null ? `${download.percent}%` : null;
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
      aria-label="On-device book summary"
    >
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/15 text-amber-700">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h5 className="truncate font-serif text-sm font-medium text-[#2e261a]">
              On-device summary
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
            A private literary summary, written on this device by {SUMMARIZER_LABEL} and
            read aloud by Kitten TTS. The summary model ({SUMMARIZER_SIZE}) downloads
            once, then everything works offline.
          </p>
        )}

        {phase === 'preparing' && (
          <div className="flex items-center gap-2 text-xs text-neutral-600">
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-amber-600 border-t-transparent" />
            Fetching the full text…
          </div>
        )}

        {phase === 'generating' && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 text-xs text-neutral-600">
              <span className="h-3 w-3 animate-spin rounded-full border-2 border-amber-600 border-t-transparent" />
              {download ? download.label : 'Writing the summary on this device…'}
              {downloadDetail && (
                <span className="ml-auto font-mono text-[10px] text-amber-700">
                  {downloadDetail}
                </span>
              )}
            </div>
            {download?.percent != null && (
              <div className="h-1 w-full overflow-hidden rounded-full bg-black/10">
                <div
                  className="h-full rounded-full bg-amber-600 transition-[width] duration-300"
                  style={{ width: `${download.percent}%` }}
                />
              </div>
            )}
            <div className="flex flex-col gap-1.5 pt-1">
              <span className="h-2.5 w-full animate-pulse rounded bg-black/10" />
              <span className="h-2.5 w-11/12 animate-pulse rounded bg-black/10" />
              <span className="h-2.5 w-4/5 animate-pulse rounded bg-black/10" />
            </div>
          </div>
        )}

        {phase === 'error' && (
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
        <button
          onClick={handleGenerate}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-xl border border-amber-600/30 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-800 transition-all hover:bg-amber-500/25 active:scale-95 disabled:cursor-wait disabled:opacity-60 cursor-pointer"
        >
          {busy ? (
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-amber-700 border-t-transparent" />
          ) : summary ? (
            <RefreshCw className="h-3.5 w-3.5" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          <span>{busy ? 'Working…' : summary ? 'Regenerate' : 'Summarize'}</span>
        </button>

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
        Generated locally by {SUMMARIZER_LABEL} · Voice by Kitten TTS. Nothing leaves this device.
      </p>
    </section>
  );
}