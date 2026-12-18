'use client';

import { useEffect, useRef, useState } from 'react';
import { splitForSpeech } from '@/lib/ai/speechChunks';
import { pageAudio } from './pageAudio';
import type { SummaryStreamSubscription } from './useSpreadSummaries';

/**
 * Real-time, displayed-page-synced voice engine for the reader.
 *
 * - Both `full` and `summary` key on the exact 0-based displayed page index.
 * - Pressing Play (`toggle(program, startAt)`) starts on the exact displayed
 *   page/spread, falling back to the saved position only when omitted.
 * - For `summary`, sentences pushed by the SSE stream go straight into
 *   `pageAudio.beginStream()` so speech begins on sentence 1 while sentences
 *   2–4 are still streaming from NVIDIA NIM.
 * - Epoch checks cancel stale async work immediately on page flip or switch.
 * - Both programs auto-advance the displayed spread when playback finishes.
 */

export type VoiceProgram = 'full' | 'summary';
export type VoiceStatus = 'idle' | 'preparing' | 'speaking' | 'paused';

export interface VoiceState {
  program: VoiceProgram | null;
  status: VoiceStatus;
  /** 0-based page index the voice is currently reading. */
  position: number;
  /** Total pages in the book. */
  total: number;
  /** Human-readable failure reason when playback could not start. */
  error: string;
}

interface UseBookVoiceArgs {
  pages: { paragraphs: string[] }[];
  step: number;
  voice: string;
  speed: number;
  /** Real-time streaming summary subscription keyed by exact displayed page index. */
  subscribeSummaryStream?: (
    pageIndex: number,
    opts?: { retry?: boolean; onSentence?: (sentence: string) => void }
  ) => SummaryStreamSubscription;
  /** Prefetch the next spread's summary once the active spread begins speaking. */
  prefetchNextSummary?: (pageIndex: number) => void;
  /** Non-streaming fallback for callers/tests without `subscribeSummaryStream`. */
  getSummaryText?: (pageIndex: number) => Promise<string>;
}

const positionKey = (bookId: string, program: VoiceProgram) =>
  `bibliotheca:voice:${bookId}:${program}:page`;

function loadPosition(bookId: string, program: VoiceProgram): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(positionKey(bookId, program));
    const n = raw ? Number(raw) : 0;
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

function savePosition(bookId: string, program: VoiceProgram, page: number): void {
  try {
    window.localStorage.setItem(positionKey(bookId, program), String(page));
  } catch {
    // Storage unavailable — session still works in memory.
  }
}

export function useBookVoice({
  pages,
  step,
  voice,
  speed,
  subscribeSummaryStream,
  prefetchNextSummary,
  getSummaryText,
}: UseBookVoiceArgs) {
  const [state, setState] = useState<VoiceState>({
    program: null,
    status: 'idle',
    position: 0,
    total: 0,
    error: '',
  });

  const alive = useRef(true);
  const pagesRef = useRef(pages);
  const stepRef = useRef(step);
  const voiceRef = useRef(voice);
  const speedRef = useRef(speed);
  const subscribeRef = useRef(subscribeSummaryStream);
  const prefetchNextRef = useRef(prefetchNextSummary);
  const getSummaryTextRef = useRef(getSummaryText);
  const bookIdRef = useRef('');
  const onAdvanceRef = useRef<(page: number) => void>(() => {});
  const epochRef = useRef(0);
  const activeUnsubRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    pagesRef.current = pages;
    stepRef.current = step;
    voiceRef.current = voice;
    speedRef.current = speed;
    subscribeRef.current = subscribeSummaryStream;
    prefetchNextRef.current = prefetchNextSummary;
    getSummaryTextRef.current = getSummaryText;
  });

  useEffect(() => {
    pageAudio.setPlaybackSpeed(speed);
  }, [speed]);

  const programRef = useRef<VoiceProgram | null>(null);
  const statusRef = useRef<VoiceStatus>('idle');
  const positionRef = useRef(0);
  const selfAdvancingRef = useRef(false);

  const setStateSafe = (next: Partial<VoiceState>) => {
    if (!alive.current) return;
    setState((cur) => ({ ...cur, ...next }));
  };

  const isStale = (program: VoiceProgram, epoch: number) =>
    !alive.current ||
    epochRef.current !== epoch ||
    programRef.current !== program ||
    (statusRef.current !== 'preparing' && statusRef.current !== 'speaking');

  const fullTextAt = (position: number): string => {
    const left = pagesRef.current[position]?.paragraphs ?? [];
    const right =
      stepRef.current >= 2 ? (pagesRef.current[position + 1]?.paragraphs ?? []) : [];
    return [...left, ...right].join(' ').trim();
  };

  /** Warm only the single upcoming spread at low priority. */
  const warmNext = (program: VoiceProgram, position: number, epoch: number) => {
    const next = position + stepRef.current;
    if (next >= pagesRef.current.length || isStale(program, epoch)) return;
    if (program === 'full') {
      const text = fullTextAt(next);
      if (!text) return;
      for (const chunk of splitForSpeech(text)) {
        if (isStale(program, epoch)) return;
        void pageAudio.prepare(chunk, voiceRef.current, speedRef.current, 'low').catch(() => undefined);
      }
      return;
    }
    prefetchNextRef.current?.(position);
  };

  const stopEngine = () => {
    activeUnsubRef.current?.();
    activeUnsubRef.current = null;
    pageAudio.stop();
    pageAudio.setOnEnded(null);
    epochRef.current++;
  };

  const installOnEnded = () => {
    pageAudio.setOnEnded(() => {
      if (!alive.current) return;
      const prog = programRef.current;
      if (!prog || statusRef.current !== 'speaking') return;
      const next = positionRef.current + stepRef.current;
      const limit = pagesRef.current.length;
      if (next >= limit) {
        stopEngine();
        statusRef.current = 'idle';
        positionRef.current = 0;
        if (bookIdRef.current) savePosition(bookIdRef.current, prog, 0);
        setStateSafe({ status: 'idle', position: 0, error: '' });
        return;
      }
      positionRef.current = next;
      if (bookIdRef.current) savePosition(bookIdRef.current, prog, next);
      setStateSafe({ position: next, status: 'preparing', error: '' });
      selfAdvancingRef.current = true;
      onAdvanceRef.current(next);
      epochRef.current++;
      const nextEpoch = epochRef.current;
      void speakPosition(prog, next, nextEpoch);
    });
  };

  const startProgram = (program: VoiceProgram, startAt: number, total: number, epoch: number) => {
    positionRef.current = startAt;
    statusRef.current = 'preparing';
    if (bookIdRef.current) savePosition(bookIdRef.current, program, startAt);
    setStateSafe({ program, status: 'preparing', position: startAt, total, error: '' });
    installOnEnded();
    void speakPosition(program, startAt, epoch);
  };

  const play = (program: VoiceProgram, startAt?: number) => {
    if (programRef.current === program && statusRef.current !== 'idle') return;
    stopEngine();
    epochRef.current++;
    const epoch = epochRef.current;
    programRef.current = program;
    const total = pagesRef.current.length;
    if (total === 0) {
      statusRef.current = 'idle';
      setStateSafe({ program, status: 'idle', position: 0, total: 0, error: '' });
      return;
    }
    const target =
      typeof startAt === 'number' && Number.isFinite(startAt)
        ? Math.min(Math.max(0, Math.floor(startAt)), total - 1)
        : Math.min(loadPosition(bookIdRef.current, program), total - 1);
    startProgram(program, target, total, epoch);
  };

  const syncTo = (position: number) => {
    const prog = programRef.current;
    if (!prog) return;
    const limit = pagesRef.current.length;
    if (limit <= 0) return;
    const clamped = Math.min(Math.max(0, Math.floor(position)), limit - 1);
    if (statusRef.current === 'paused') {
      positionRef.current = clamped;
      if (bookIdRef.current) savePosition(bookIdRef.current, prog, clamped);
      setStateSafe({ position: clamped, error: '' });
      return;
    }
    if (statusRef.current !== 'speaking' && statusRef.current !== 'preparing') return;
    if (clamped === positionRef.current) return;
    activeUnsubRef.current?.();
    activeUnsubRef.current = null;
    pageAudio.stop();
    installOnEnded();
    epochRef.current++;
    const epoch = epochRef.current;
    positionRef.current = clamped;
    if (bookIdRef.current) savePosition(bookIdRef.current, prog, clamped);
    statusRef.current = 'preparing';
    setStateSafe({ position: clamped, status: 'preparing', error: '' });
    void speakPosition(prog, clamped, epoch);
  };

  const skipOrStopEmpty = async (
    program: VoiceProgram,
    position: number,
    epoch: number
  ): Promise<void> => {
    const next = position + stepRef.current;
    if (next >= pagesRef.current.length) {
      statusRef.current = 'idle';
      setStateSafe({
        status: 'idle',
        error: program === 'summary' ? 'Summary unavailable for this page.' : '',
      });
      return;
    }
    positionRef.current = next;
    setStateSafe({ position: next });
    selfAdvancingRef.current = true;
    onAdvanceRef.current(next);
    return speakPosition(program, next, epoch);
  };

  const speakPosition = async (
    program: VoiceProgram,
    position: number,
    epoch: number
  ): Promise<void> => {
    try {
      if (program === 'full') {
        const text = fullTextAt(position);
        if (isStale(program, epoch)) return;
        if (!text) return skipOrStopEmpty(program, position, epoch);
        await pageAudio.playText(text, voiceRef.current, speedRef.current, {
          isCancelled: () => isStale(program, epoch),
          onFirstChunkReady: () => {
            if (isStale(program, epoch)) return;
            statusRef.current = 'speaking';
            setStateSafe({ status: 'speaking', error: '' });
            warmNext(program, position, epoch);
          },
        });
        return;
      }

      // Real-time streaming Summary path: speaks sentence 1 as soon as it lands from SSE.
      if (subscribeRef.current) {
        let receivedSentence = false;
        const stream = pageAudio.beginStream(voiceRef.current, speedRef.current, {
          isCancelled: () => isStale(program, epoch),
          onFirstChunkReady: () => {
            if (isStale(program, epoch)) return;
            statusRef.current = 'speaking';
            setStateSafe({ status: 'speaking', error: '' });
            warmNext(program, position, epoch);
          },
        });

        const sub = subscribeRef.current(position, {
          onSentence: (sentence) => {
            if (isStale(program, epoch)) return;
            receivedSentence = true;
            stream.push(sentence);
          },
        });
        activeUnsubRef.current = sub.unsubscribe;

        try {
          if (sub.fromCache) {
            const cached = await sub.promise;
            if (isStale(program, epoch)) {
              stream.finish();
              return;
            }
            if (!cached) {
              stream.finish();
              return skipOrStopEmpty(program, position, epoch);
            }
            receivedSentence = true;
            stream.push(cached);
            stream.finish();
          } else {
            const finalText = await sub.promise;
            if (!receivedSentence && finalText && !isStale(program, epoch)) {
              receivedSentence = true;
              stream.push(finalText);
            }
            stream.finish();
          }
          await stream.done;
          if (!receivedSentence && !isStale(program, epoch)) {
            return skipOrStopEmpty(program, position, epoch);
          }
        } catch (err) {
          stream.finish();
          await stream.done.catch(() => undefined);
          throw err;
        } finally {
          sub.unsubscribe();
          if (activeUnsubRef.current === sub.unsubscribe) {
            activeUnsubRef.current = null;
          }
        }
        return;
      }

      // Fallback non-streaming path.
      const text = (await getSummaryTextRef.current?.(position)) ?? '';
      if (isStale(program, epoch)) return;
      if (!text) return skipOrStopEmpty(program, position, epoch);
      await pageAudio.playText(text, voiceRef.current, speedRef.current, {
        isCancelled: () => isStale(program, epoch),
        onFirstChunkReady: () => {
          if (isStale(program, epoch)) return;
          statusRef.current = 'speaking';
          setStateSafe({ status: 'speaking', error: '' });
          warmNext(program, position, epoch);
        },
      });
    } catch (err) {
      if (!alive.current || epochRef.current !== epoch || programRef.current !== program) return;
      stopEngine();
      statusRef.current = 'idle';
      setStateSafe({
        status: 'idle',
        error: err instanceof Error ? err.message : 'Audio playback failed.',
      });
    }
  };

  const toggle = (program: VoiceProgram, startAt?: number) => {
    if (programRef.current !== program || statusRef.current === 'idle') {
      play(program, startAt);
      return;
    }
    if (statusRef.current === 'speaking' || statusRef.current === 'preparing') {
      stopEngine();
      epochRef.current++;
      statusRef.current = 'paused';
      if (bookIdRef.current) savePosition(bookIdRef.current, program, positionRef.current);
      setStateSafe({ status: 'paused' });
      return;
    }
    if (statusRef.current === 'paused') {
      epochRef.current++;
      const epoch = epochRef.current;
      statusRef.current = 'preparing';
      setStateSafe({ status: 'preparing', error: '' });
      installOnEnded();
      void speakPosition(program, positionRef.current, epoch);
    }
  };

  const stop = () => {
    stopEngine();
    epochRef.current++;
    if (bookIdRef.current && programRef.current) {
      savePosition(bookIdRef.current, programRef.current, positionRef.current);
    }
    programRef.current = null;
    statusRef.current = 'idle';
    positionRef.current = 0;
    setStateSafe({ program: null, status: 'idle', position: 0, error: '' });
  };

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      activeUnsubRef.current?.();
      activeUnsubRef.current = null;
      pageAudio.stop();
      pageAudio.setOnEnded(null);
    };
  }, []);

  const rememberBook = (bookId: string) => {
    bookIdRef.current = bookId;
  };

  const setOnAdvance = (fn: (page: number) => void) => {
    onAdvanceRef.current = fn;
  };

  const consumeSelfAdvance = (): boolean => {
    const v = selfAdvancingRef.current;
    selfAdvancingRef.current = false;
    return v;
  };

  const clearSelfAdvance = () => {
    selfAdvancingRef.current = false;
  };

  const warm = () => pageAudio.warm();

  return {
    state,
    play,
    toggle,
    stop,
    syncTo,
    warm,
    rememberBook,
    setOnAdvance,
    consumeSelfAdvance,
    clearSelfAdvance,
  };
}
