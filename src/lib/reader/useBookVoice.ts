'use client';

import { useEffect, useRef, useState } from 'react';
import { pageAudio } from './pageAudio';

/**
 * Windowed, resumable voice for the reader.
 *
 * A rolling window of synthesized audio stays ahead of playback: the present
 * position plays while the next few are generated in the background, so the
 * auto page turn is gapless and never waits on synthesis. Everything is cached
 * for the whole session (and the TTS worker keeps its own cache too), so a
 * page that was heard once is instant thereafter.
 *
 * Pausing keeps the position; pressing play resumes from exactly where the
 * voice stopped — never from the start. When the reader turns a page by hand
 * (or the 3D volume reports a new cursor) the voice snaps to that page.
 *
 * Two programs share one engine: `full` reads the book itself, `summary`
 * reads AI summaries chunk by chunk (six pages per chunk, via the NIM proxy).
 * Each program remembers its own position per book.
 */

export type VoiceProgram = 'full' | 'summary';
export type VoiceStatus = 'idle' | 'preparing' | 'speaking' | 'paused';

export interface VoiceState {
  program: VoiceProgram | null;
  status: VoiceStatus;
  /** Page (full) or summary chunk (summary) the voice is on. */
  position: number;
  /** How many chunks/positions exist for the active program. */
  total: number;
}

export const VOICE_WINDOW = 6;

interface UseBookVoiceArgs {
  pages: { paragraphs: string[] }[];
  step: number;
  voice: string;
  speed: number;
  /** Builds the text for a summary chunk; throws when the API is unavailable. */
  getSummaryText: (chunkIndex: number) => Promise<string>;
  summaryChunkCount: number;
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
    // Storage unavailable — the session still resumes in memory.
  }
}

export function useBookVoice({
  pages,
  step,
  voice,
  speed,
  getSummaryText,
  summaryChunkCount,
}: UseBookVoiceArgs) {
  const [state, setState] = useState<VoiceState>({
    program: null,
    status: 'idle',
    position: 0,
    total: 0,
  });

  const alive = useRef(true);
  const pagesRef = useRef(pages);
  const stepRef = useRef(step);
  const voiceRef = useRef(voice);
  const speedRef = useRef(speed);
  const getSummaryTextRef = useRef(getSummaryText);
  const summaryCountRef = useRef(summaryChunkCount);
  const bookIdRef = useRef('');
  const onAdvanceRef = useRef<(page: number) => void>(() => {});
  // Incremented on every play/stop/sync to cancel in-flight async work.
  const epochRef = useRef(0);
  // Retry bookkeeping for summary chunks that came back empty (still
  // generating or just failed): position -> attempts so far.
  const summaryRetriesRef = useRef<Map<number, number>>(new Map());

  // Mirrors for callbacks that fire long after render.
  useEffect(() => {
    pagesRef.current = pages;
    stepRef.current = step;
    voiceRef.current = voice;
    speedRef.current = speed;
    getSummaryTextRef.current = getSummaryText;
    summaryCountRef.current = summaryChunkCount;
  });

  const programRef = useRef<VoiceProgram | null>(null);
  const statusRef = useRef<VoiceStatus>('idle');
  const positionRef = useRef(0);
  // Set while the voice itself is moving the visible page (auto-advance), so
  // the reader's page-change effect can tell its own turns from the user's.
  const selfAdvancingRef = useRef(false);

  const setStateSafe = (next: Partial<VoiceState>) => {
    if (!alive.current) return;
    setState((cur) => ({ ...cur, ...next }));
  };

  const textForPosition = (program: VoiceProgram, position: number): Promise<string> => {
    if (program === 'full') {
      // Read both pages of the spread (left + right) as one continuous text.
      const left = pagesRef.current[position]?.paragraphs ?? [];
      const right = pagesRef.current[position + 1]?.paragraphs ?? [];
      const text = [...left, ...right].join(' ').trim();
      return Promise.resolve(text);
    }
    return getSummaryTextRef.current(position);
  };

  /** Positions covered by the rolling lookahead window. */
  const windowPositions = (program: VoiceProgram, from: number): number[] => {
    const step = program === 'full' ? stepRef.current : 1;
    const limit =
      program === 'full' ? pagesRef.current.length : summaryCountRef.current;
    const out: number[] = [];
    for (let i = from; i < limit && out.length < VOICE_WINDOW; i += step) out.push(i);
    return out;
  };

  /** Synthesize (or serve from cache) the text at a position. */
  const preparePosition = (program: VoiceProgram, position: number): Promise<Float32Array> => {
    return textForPosition(program, position).then((text) => {
      if (!text) return new Float32Array(0);
      return pageAudio.prepare(text, voiceRef.current, speedRef.current);
    });
  };

  /** Keep a rolling window of synthesized audio ahead of the playhead. */
  const warmWindow = (program: VoiceProgram, from: number) => {
    for (const p of windowPositions(program, from)) {
      void preparePosition(program, p).catch(() => undefined);
    }
  };

  const stopEngine = () => {
    pageAudio.stop();
    pageAudio.setOnEnded(null);
    epochRef.current++;
  };

  /** Play (or resume) the given program from its remembered position. */
  const play = (program: VoiceProgram) => {
    if (programRef.current === program && statusRef.current !== 'idle') return;
    stopEngine();
    epochRef.current++;
    const epoch = epochRef.current;
    programRef.current = program;
    const total = program === 'full' ? pagesRef.current.length : summaryCountRef.current;
    if (total === 0) {
      setStateSafe({ program, status: 'idle', position: 0, total: 0 });
      return;
    }
    // Resume from the saved position, clamped to what exists now.
    const saved = Math.min(loadPosition(bookIdRef.current, program), total - 1);
    startProgram(program, saved, total, epoch);
  };

  /** Play the summary program starting at a specific chunk (generate then read). */
  const playSummaryAt = (chunkIndex: number) => {
    stopEngine();
    epochRef.current++;
    const epoch = epochRef.current;
    programRef.current = 'summary';
    const total = summaryCountRef.current;
    if (total === 0) {
      setStateSafe({ program: 'summary', status: 'idle', position: 0, total: 0 });
      return;
    }
    const clamped = Math.min(Math.max(0, chunkIndex), total - 1);
    startProgram('summary', clamped, total, epoch);
  };

  const startProgram = (program: VoiceProgram, startAt: number, total: number, epoch: number) => {
    positionRef.current = startAt;
    statusRef.current = 'preparing';
    setStateSafe({ program, status: 'preparing', position: startAt, total });

    pageAudio.setOnEnded(() => {
      if (!alive.current) return;
      const prog = programRef.current;
      if (!prog || statusRef.current !== 'speaking') return;
      const st = prog === 'full' ? stepRef.current : 1;
      const next = positionRef.current + st;
      const limit = prog === 'full' ? pagesRef.current.length : summaryCountRef.current;
      if (next >= limit) {
        stopEngine();
        statusRef.current = 'idle';
        positionRef.current = 0;
        if (bookIdRef.current) savePosition(bookIdRef.current, prog, 0);
        setStateSafe({ status: 'idle', position: 0 });
        return;
      }
      positionRef.current = next;
      if (bookIdRef.current) savePosition(bookIdRef.current, prog, next);
      setStateSafe({ position: next, status: 'preparing' });
      if (prog === 'full') {
        selfAdvancingRef.current = true;
        onAdvanceRef.current(next);
      }
      // Keep the lookahead window rolling while this page plays.
      warmWindow(prog, next + st);
      epochRef.current++;
      const nextEpoch = epochRef.current;
      void speakPosition(prog, next, nextEpoch);
    });

    warmWindow(program, startAt);
    void speakPosition(program, startAt, epoch);
  };

  /**
   * Snap the running voice to a page the reader turned by hand (or that the
   * 3D volume reported). Without this the voice would keep reading the page
   * it started on while the book shows a different one. The reader already
   * shows the target page, so no flip signal is sent back.
   */
  const syncTo = (position: number) => {
    const prog = programRef.current;
    if (!prog) return;
    // While paused, just update the stored position so a later resume
    // starts from the page the reader is actually looking at.
    if (statusRef.current === 'paused') {
      const limit = prog === 'full' ? pagesRef.current.length : summaryCountRef.current;
      const clamped = Math.min(Math.max(0, Math.floor(position)), limit - 1);
      positionRef.current = clamped;
      if (bookIdRef.current) savePosition(bookIdRef.current, prog, clamped);
      setStateSafe({ position: clamped });
      return;
    }
    if (statusRef.current !== 'speaking' && statusRef.current !== 'preparing') return;
    const limit = prog === 'full' ? pagesRef.current.length : summaryCountRef.current;
    const clamped = Math.min(Math.max(0, Math.floor(position)), limit - 1);
    if (clamped === positionRef.current) return;
    // A manual turn while this program plays: jump to the new page.
    pageAudio.stop();
    pageAudio.setOnEnded(null);
    epochRef.current++;
    const epoch = epochRef.current;
    positionRef.current = clamped;
    if (bookIdRef.current) savePosition(bookIdRef.current, prog, clamped);
    statusRef.current = 'preparing';
    setStateSafe({ position: clamped, status: 'preparing' });
    warmWindow(prog, clamped);
    void speakPosition(prog, clamped, epoch);
  };

  const speakPosition = async (program: VoiceProgram, position: number, epoch: number) => {
    try {
      const samples = await preparePosition(program, position);
      if (!alive.current || epochRef.current !== epoch) return;
      if (programRef.current !== program) return;
      if (statusRef.current !== 'preparing' && statusRef.current !== 'speaking') return;
      if (samples.length === 0) {
        // For the full program an empty page means "skip ahead". For the
        // summary program an empty result usually means the chunk is still
        // generating (or just failed): retry a few times with a pause instead
        // of skipping, so the voice never races ahead of the summarizer.
        if (program === 'summary' && position < summaryCountRef.current) {
          const tries = (summaryRetriesRef.current.get(position) ?? 0) + 1;
          summaryRetriesRef.current.set(position, tries);
          if (tries <= 3) {
            await new Promise((r) => setTimeout(r, 1500 * tries));
            if (!alive.current || epochRef.current !== epoch) return;
            if (programRef.current !== program) return;
            if (statusRef.current !== 'preparing' && statusRef.current !== 'speaking') return;
            return speakPosition(program, position, epoch);
          }
          // Genuinely empty/failed after retries: move on.
          summaryRetriesRef.current.delete(position);
        }
        const st = program === 'full' ? stepRef.current : 1;
        const next = position + st;
        const limit = program === 'full' ? pagesRef.current.length : summaryCountRef.current;
        if (next >= limit) {
          statusRef.current = 'idle';
          setStateSafe({ status: 'idle' });
          return;
        }
        positionRef.current = next;
        setStateSafe({ position: next });
        if (program === 'full') {
          selfAdvancingRef.current = true;
          onAdvanceRef.current(next);
        }
        return speakPosition(program, next, epoch);
      }
      // A position that finally produced audio: clear any retry bookkeeping.
      summaryRetriesRef.current.delete(position);
      statusRef.current = 'speaking';
      setStateSafe({ status: 'speaking' });
      await pageAudio.play(samples);
      // warmWindow already queued the rest of the window while this played.
    } catch (err) {
      if (!alive.current || programRef.current !== program) return;
      stopEngine();
      statusRef.current = 'idle';
      setStateSafe({ status: 'idle' });
    }
  };

  /** Pause keeps the position; play resumes from it. */
  const toggle = (program: VoiceProgram) => {
    if (programRef.current !== program) {
      play(program);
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
      setStateSafe({ status: 'preparing' });
      warmWindow(program, positionRef.current);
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
    setStateSafe({ program: null, status: 'idle', position: 0 });
  };

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      pageAudio.stop();
      pageAudio.setOnEnded(null);
    };
  }, []);

  // Remember which book is open so positions persist per volume.
  const rememberBook = (bookId: string) => {
    bookIdRef.current = bookId;
  };

  // The reader installs this so the voice can move the visible page.
  const setOnAdvance = (fn: (page: number) => void) => {
    onAdvanceRef.current = fn;
  };

  /**
   * True when the last page change was caused by the voice's own auto-advance
   * (not by the reader). The reader consumes this to avoid snapping the voice
   * back to a page it just moved on from.
   */
  const consumeSelfAdvance = (): boolean => {
    const v = selfAdvancingRef.current;
    selfAdvancingRef.current = false;
    return v;
  };

  /**
   * Drop any pending self-advance flag. The reader calls this when the user
   * navigates by hand, so a turn made during the voice's async 3D flip is
   * never mistaken for the voice's own move.
   */
  const clearSelfAdvance = () => {
    selfAdvancingRef.current = false;
  };

  return { state, play, playSummaryAt, toggle, stop, syncTo, rememberBook, setOnAdvance, consumeSelfAdvance, clearSelfAdvance };
}