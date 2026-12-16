'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { pageAudio } from './pageAudio';

export function usePageAudio(pages: { paragraphs: string[] }[], page: number, setPage: (n: number) => void, voice: string, speed: number) {
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const alive = useRef(true);
  const state = useRef({ page, playing });
  state.current = { page, playing };
  const textOf = useCallback((i: number) => (pages[i]?.paragraphs ?? []).join(' '), [pages]);

  // prefetch next + next-next in parallel (cached, silent)
  useEffect(() => {
    if (!pages.length) return;
    pageAudio.prepare(textOf(page + 1), voice, speed).catch(() => {});
    pageAudio.prepare(textOf(page + 2), voice, speed).catch(() => {});
  }, [page, pages, voice, speed, textOf]);

  // auto-advance when a page finishes
  useEffect(() => {
    pageAudio.onEnded = () => {
      const { page: p, playing: pl } = state.current;
      if (!pl) return;
      if (p + 1 < pages.length) setPage(p + 1);
      else setPlaying(false);
    };
    return () => {
      pageAudio.onEnded = null;
    };
  }, [pages.length, setPage]);

  // when page changes while playing, play it (from cache)
  useEffect(() => {
    if (!state.current.playing || !pages.length) return;
    let cancel = false;
    setLoading(true);
    pageAudio.prepare(textOf(page), voice, speed)
      .then((s) => {
        if (!cancel && alive.current) {
          setLoading(false);
          return pageAudio.play(s);
        }
      })
      .catch(() => {
        if (!cancel) {
          setLoading(false);
          setPlaying(false);
        }
      });
    return () => {
      cancel = true;
    };
  }, [page, voice, speed, pages.length, textOf]);

  const toggle = useCallback(async () => {
    if (state.current.playing) {
      pageAudio.stop();
      setPlaying(false);
      return;
    }
    setPlaying(true);
    setLoading(true);
    try {
      const s = await pageAudio.prepare(textOf(state.current.page), voice, speed);
      if (alive.current) {
        setLoading(false);
        await pageAudio.play(s);
      }
    } catch {
      setLoading(false);
      setPlaying(false);
    }
  }, [voice, speed, textOf]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      pageAudio.stop();
    };
  }, []);

  return { playing, loading, toggle };
}
