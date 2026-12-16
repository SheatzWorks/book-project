'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { pageAudio } from './pageAudio';

interface UsePageAudioOptions {
  pages: { paragraphs: string[] }[];
  /** Index of the page currently on screen (left page of the spread). */
  page: number;
  /** Pages per view step: 2 for a spread, 1 for the single-page stage. */
  step: number;
  voice: string;
  speed: number;
  /**
   * Moves the reader to the next spread once the present page's audio
   * completes. The reader decides how (3D flip signal or a direct page set),
   * so the voice, the book and the panel stay in lockstep.
   */
  advance: () => void;
}

/**
 * Page-level spoken reading for the standalone reader.
 *
 * Pressing play synthesizes and speaks the present page. While it plays, the
 * next spread is synthesized in the background so the page turn the moment the
 * audio completes is gapless: `onEnded` calls `advance()`, the reader flips to
 * the next spread, and the hook starts playback from the warm cache.
 */
export function usePageAudio({
  pages,
  page,
  step,
  voice,
  speed,
  advance,
}: UsePageAudioOptions) {
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const alive = useRef(true);
  // Mirrored so the audio callbacks always read the freshest reader state
  // without re-subscribing pageAudio.onEnded on every render.
  const stateRef = useRef({ page, playing, step, pagesLen: pages.length });
  const advanceRef = useRef(advance);
  const pagesRef = useRef(pages);

  useEffect(() => {
    stateRef.current = { page, playing, step, pagesLen: pages.length };
    pagesRef.current = pages;
  }, [page, playing, step, pages]);

  useEffect(() => {
    advanceRef.current = advance;
  });

  // The present page's text, memoized by value: incremental Gutenberg
  // pagination keeps swapping the pages array (every ~256 pages paginated),
  // but the text on screen rarely changes. Depending on the array identity
  // used to re-run the speak effect on every pagination chunk and restart
  // the voice mid-sentence; depending on the string compares by value.
  const text = useMemo(() => (pages[page]?.paragraphs ?? []).join(' ').trim(), [pages, page]);

  // Auto-advance when a page's audio finishes. Installed once; all reads go
  // through the refs above.
  useEffect(() => {
    pageAudio.onEnded = () => {
      const { page: p, playing: pl, step: st, pagesLen } = stateRef.current;
      if (!pl) return;
      if (p + st <= pagesLen - 1) advanceRef.current();
      else setPlaying(false);
    };
    return () => {
      pageAudio.onEnded = null;
    };
  }, []);

  // Speak the present page whenever playback starts, the page turns, or the
  // voice/speed changes; warm the next spread's audio while this one plays.
  useEffect(() => {
    if (!playing) return;
    if (pagesRef.current.length === 0) return;
    let cancel = false;

    if (!text) {
      // Empty spread (past the end, or text still loading) — stop instead of
      // playing silence and never receiving an ended event. Deferred one tick
      // so the effect body never sets state synchronously.
      const t = setTimeout(() => {
        if (!cancel) setPlaying(false);
      }, 0);
      return () => {
        cancel = true;
        clearTimeout(t);
      };
    }

    // Deferred one tick so the effect body never sets state synchronously;
    // everything below runs in the timer / promise continuations.
    const busyTimer = setTimeout(() => {
      if (cancel) return;
      setLoading(true);
      pageAudio
        .prepare(text, voice, speed)
        .then((samples) => {
          if (cancel || !alive.current) return;
          setLoading(false);
          if (samples.length === 0) {
            setPlaying(false);
            return;
          }
          void pageAudio.play(samples);

          // Pre-synthesize the next spread while the present one is being
          // read: the worker queues it behind the finished synthesis, so the
          // auto page turn resumes from cache with no audible gap.
          const nextIndex = page + step;
          const nextPages = pagesRef.current;
          const nextText = (nextPages[nextIndex]?.paragraphs ?? []).join(' ').trim();
          if (nextText) {
            void pageAudio.prepare(nextText, voice, speed).catch(() => undefined);
          }
        })
        .catch(() => {
          if (!cancel) {
            setLoading(false);
            setPlaying(false);
          }
        });
    }, 0);

    return () => {
      cancel = true;
      clearTimeout(busyTimer);
    };
  }, [page, playing, voice, speed, step, text]);

  const toggle = useCallback(() => {
    if (stateRef.current.playing) {
      pageAudio.stop();
      setPlaying(false);
      return;
    }
    setPlaying(true);
  }, []);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      pageAudio.stop();
    };
  }, []);

  return { playing, loading, toggle };
}