'use client';

/**
 * The on-device summary card shown while a volume is open in the 3D reader.
 *
 * Both models are local: a small T5 summarizer writes the summary, Kitten TTS
 * reads it aloud. The first summary downloads the weights (~39 MB) and shows
 * progress; later summaries are instant and work offline.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Cpu,
  Play,
  RefreshCw,
  Sparkles,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import type { BookItem } from '@/types/book';
import { getBookSummarizer } from '@/lib/ai/summarizerClient';
import { SUMMARIZER_LABEL } from '@/lib/ai/summarizerCore';
import { getKittenVoice } from '@/lib/ai/kittenClient';
import {
  KITTEN_VOICES,
  type KittenVoice,
  type VoiceProgress,
} from '@/lib/ai/kittenVoices';
import { readSummary, writeSummary } from '@/lib/ai/summaryCache';
import { buildSummaryInput, type SummarySource } from '@/lib/ai/summaryPrompt';

interface AISummaryPanelProps {
  book: BookItem;
  onClose: () => void;
}

type Phase = 'idle' | 'preparing' | 'generating' | 'done' | 'error';
type VoiceState = 'idle' | 'preparing' | 'speaking';

function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AISummaryPanel({ book, onClose }: AISummaryPanelProps) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [summary, setSummary] = useState('');
  const [source, setSource] = useState<SummarySource | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [download, setDownload] = useState<{ label: string; percent: number | null } | null>(null);
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [voiceProgress, setVoiceProgress] = useState<VoiceProgress | null>(null);
  const [voice, setVoice] = useState<KittenVoice>('expr-voice-3-f');
  const [copied, setCopied] = useState(false);

  const mounted = useRef(true);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Load a previously generated summary whenever the open volume changes.
  useEffect(() => {
    mounted.current = true;
    const cached = readSummary(book.id);
    setSummary(cached?.text ?? '');
    setSource(cached?.source ?? null);
    setPhase(cached ? 'done' : 'idle');
    setError(null);
    setDownload(null);

    return () => {
      mounted.current = false;
      if (copyTimer.current) clearTimeout(copyTimer.current);
      getKittenVoice().stop();
    };
  }, [book.id]);

  const busy = phase === 'preparing' || phase === 'generating';

  const handleGenerate = useCallback(async () => {
    if (busy) return;

    getKittenVoice().stop();
    setVoiceState('idle');
    setError(null);
    setDownload(null);
    setSummary('');
    setSource(null);
    setPhase('preparing');

    try {
      const input = await buildSummaryInput(book);
      if (!mounted.current) return;
      if (!input) {
        throw new Error(
          'There is no readable text for this volume yet. Open it in the reader once so its text can be fetched, then try again.'
        );
      }

      setSource(input.source);
      setPhase('generating');

      const text = await getBookSummarizer().summarize(
        { title: book.title, author: book.author, excerpt: input.excerpt },
        {
          onProgress: (progress) => {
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
        }
      );

      if (!mounted.current) return;
      if (!text) throw new Error('The model returned an empty summary. Try again.');

      writeSummary(book.id, text, input.source);
      setSummary(text);
      setPhase('done');
    } catch (err) {
      if (!mounted.current) return;
      setError(err instanceof Error ? err.message : 'The summary could not be generated.');
      setPhase('error');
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
      return;
    }
    if (!summary) return;

    setVoiceProgress(null);
    setVoiceState('preparing');

    const handle = client.speak(summary, {
      voice,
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
      }
    }
  }, [summary, voice, voiceState]);

  const handleCopy = useCallback(async () => {
    if (!summary) return;
    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }, [summary]);

  const downloadDetail = download?.percent != null ? `${download.percent}%` : null;
  const voiceLabel =
    voiceState === 'preparing'
      ? voiceProgress?.stage === 'speak' && voiceProgress.total > 0
        ? `Voicing ${Math.min(voiceProgress.loaded + 1, voiceProgress.total)}/${voiceProgress.total}`
        : 'Preparing voice'
      : voiceState === 'speaking'
        ? 'Stop'
        : 'Listen';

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
            read aloud by Kitten TTS. The models download once, then work offline.
          </p>
        )}

        {phase === 'preparing' && (
          <div className="flex items-center gap-2 text-xs text-neutral-600">
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-amber-600 border-t-transparent" />
            Reading the volume…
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
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-700" />
            <p className="text-[11px] leading-relaxed text-red-800">{error}</p>
          </div>
        )}

        {summary && (
          <div className="flex flex-col gap-2">
            <p className="whitespace-pre-line font-serif text-[13px] leading-relaxed text-[#2e261a]">
              {summary}
            </p>
            {source && (
              <p className="text-[10px] font-mono uppercase tracking-wider text-neutral-500">
                {source === 'full-text'
                  ? 'From the full text'
                  : source === 'excerpt'
                    ? "From the book's sample excerpt"
                    : 'From the catalogue description'}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-black/5 pt-2.5">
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
          disabled={!summary}
          className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-700/60 bg-black/5 px-3 py-1.5 text-xs font-medium text-neutral-700 transition-all hover:bg-black/10 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
          title={voiceState === 'idle' ? 'Read the summary aloud' : 'Stop the voice'}
        >
          {voiceState === 'idle' ? (
            <Volume2 className="h-3.5 w-3.5 text-amber-700" />
          ) : (
            <Square className="h-3.5 w-3.5 text-amber-700" />
          )}
          <span>{voiceLabel}</span>
        </button>

        {summary && (
          <button
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-700/60 bg-black/5 px-3 py-1.5 text-xs font-medium text-neutral-700 transition-all hover:bg-black/10 active:scale-95 cursor-pointer"
            aria-label="Copy summary"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        )}

        {summary && (
          <label className="ml-auto inline-flex items-center gap-1.5 text-[10px] text-neutral-500">
            <Play className="h-3 w-3" aria-hidden />
            <span className="sr-only">Voice</span>
            <select
              value={voice}
              onChange={(event) => setVoice(event.target.value as KittenVoice)}
              className="cursor-pointer rounded-lg border border-neutral-700/50 bg-white/40 px-1.5 py-1 text-[10px] text-neutral-700 outline-none"
            >
              {KITTEN_VOICES.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <p className="flex items-center gap-1.5 text-[10px] leading-relaxed text-neutral-500">
        <Cpu className="h-3 w-3 shrink-0" aria-hidden />
        Generated locally by {SUMMARIZER_LABEL} · Voice by Kitten TTS. Nothing leaves this device.
      </p>
    </section>
  );
}
