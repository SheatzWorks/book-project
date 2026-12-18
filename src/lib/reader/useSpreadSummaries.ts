'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { BookItem } from '@/types/book';
import { summarizeChunkStream } from '@/lib/ai/nimSummary';

/** Storage schema v3: exact displayed spread (`page:step`), flushed boilerplate prompt cache. */
const SPREAD_SUMMARY_STORAGE_KEY = 'bibliotheca:spread-summaries:v3';
const MAX_CACHED_BOOKS = 25;

type StoredBookSummaries = { updatedAt: number; spreads: Record<string, string> };
type StoredSummaryMap = Record<string, StoredBookSummaries>;

function readStoredSpreads(bookId: string): Map<string, string> {
  const out = new Map<string, string>();
  if (typeof window === 'undefined' || !bookId) return out;
  try {
    const raw = window.localStorage.getItem(SPREAD_SUMMARY_STORAGE_KEY);
    if (!raw) return out;
    const parsed = JSON.parse(raw) as StoredSummaryMap;
    const entry = parsed?.[bookId]?.spreads;
    if (!entry || typeof entry !== 'object') return out;
    for (const [k, v] of Object.entries(entry)) {
      if (typeof v === 'string' && v.trim()) out.set(k, v);
    }
  } catch {
    // Storage unavailable or corrupted — fall back to memory only.
  }
  return out;
}

function persistSpread(bookId: string, key: string, text: string): void {
  if (typeof window === 'undefined' || !bookId || !text.trim()) return;
  try {
    const raw = window.localStorage.getItem(SPREAD_SUMMARY_STORAGE_KEY);
    const map: StoredSummaryMap = raw ? (JSON.parse(raw) as StoredSummaryMap) : {};
    const current = map[bookId]?.spreads ?? {};
    current[key] = text;
    map[bookId] = { updatedAt: Date.now(), spreads: current };

    const ids = Object.keys(map);
    if (ids.length > MAX_CACHED_BOOKS) {
      ids
        .sort((a, b) => (map[a]?.updatedAt ?? 0) - (map[b]?.updatedAt ?? 0))
        .slice(0, ids.length - MAX_CACHED_BOOKS)
        .forEach((id) => delete map[id]);
    }
    window.localStorage.setItem(SPREAD_SUMMARY_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Quota exceeded or private mode — summary still stays cached in memory.
  }
}

export interface UseSpreadSummariesOptions {
  /** False while full text is still loading or unavailable; suppresses calls. */
  ready?: boolean;
  /** Number of visible pages per spread (2 in spread mode, 1 in single-page mode). */
  step?: number;
}

interface ActiveStream {
  text: string;
  sentences: string[];
  listeners: Set<(sentence: string) => void>;
  promise: Promise<string>;
  priority: 'high' | 'low';
  controller: AbortController;
}

export interface SummaryStreamSubscription {
  /** True when the summary was already cached (no network stream started). */
  fromCache: boolean;
  /** Resolves to the complete summary text once finished (or immediately on cache hit). */
  promise: Promise<string>;
  /** Detach the live `onSentence` subscriber without aborting the shared UI stream. */
  unsubscribe: () => void;
}

/**
 * Exact displayed-page/spread summary engine with:
 * - Real-time SSE token streaming (`getStreamingText`) so words appear in ~300 ms.
 * - Live sentence fan-out (`subscribeSummaryStream`) so TTS starts speaking
 *   sentence 1 while sentences 2–4 are still streaming, with zero duplicate calls.
 * - Per-spread keys (`page:step`) so 1-page and 2-page modes never collide.
 * - Stale-stream cancellation on rapid page flips so the displayed spread always
 *   gets immediate priority on the 2-slot server semaphore.
 * - localStorage persistence (v2) for instant 0 ms hits on revisit.
 */
export function useSpreadSummaries(
  pages: { paragraphs: string[] }[],
  book: BookItem | null,
  options?: UseSpreadSummariesOptions
) {
  const ready = options?.ready ?? true;
  const step = options?.step ?? 2;

  const cacheRef = useRef<Map<string, string>>(new Map());
  const streamsRef = useRef<Map<string, ActiveStream>>(new Map());
  const failedRef = useRef<Set<string>>(new Set());
  const pagesRef = useRef(pages);
  const bookRef = useRef(book);
  const readyRef = useRef(ready);
  const stepRef = useRef(step);
  const epochRef = useRef(0);

  const [cacheVersion, setCacheVersion] = useState(0);
  const [liveStream, setLiveStream] = useState<{ key: string; text: string } | null>(null);
  const bumpCache = useCallback(() => setCacheVersion((v) => v + 1), []);

  useEffect(() => {
    pagesRef.current = pages;
    bookRef.current = book;
    readyRef.current = ready;
    stepRef.current = step;
  });

  const spreadKey = useCallback(
    (pageIndex: number) => `${Math.max(0, Math.floor(pageIndex))}:${stepRef.current}`,
    []
  );

  // Abort every stream on book change, readiness transition, or unmount.
  useEffect(() => {
    const epoch = ++epochRef.current;
    const streams = streamsRef.current;
    for (const s of streams.values()) s.controller.abort();
    streams.clear();
    cacheRef.current.clear();
    failedRef.current.clear();

    if (book?.id && ready) {
      const stored = readStoredSpreads(book.id);
      if (stored.size > 0) {
        cacheRef.current = stored;
      }
    }
    queueMicrotask(() => {
      if (epochRef.current !== epoch) return;
      setLiveStream(null);
      bumpCache();
    });

    return () => {
      for (const s of streams.values()) s.controller.abort();
      streams.clear();
    };
  }, [book?.id, ready, bumpCache]);

  const spreadText = useCallback((pageIndex: number): string => {
    const list = pagesRef.current;
    const start = Math.max(0, Math.floor(pageIndex));
    const end = Math.min(start + stepRef.current, list.length);
    const parts: string[] = [];
    for (let i = start; i < end; i++) {
      const t = (list[i]?.paragraphs ?? []).join(' ').trim();
      if (t) parts.push(t);
    }
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }, []);

  /** Abort in-flight streams that are no longer relevant to the displayed spread. */
  const focusSpread = useCallback(
    (pageIndex: number) => {
      const keepActive = spreadKey(pageIndex);
      const keepNext = spreadKey(pageIndex + stepRef.current);
      for (const [k, s] of streamsRef.current.entries()) {
        if (k === keepActive || k === keepNext) continue;
        s.controller.abort();
        streamsRef.current.delete(k);
      }
    },
    [spreadKey]
  );

  const startStream = useCallback(
    (
      pageIndex: number,
      priority: 'high' | 'low',
      onSentence?: (sentence: string) => void
    ): SummaryStreamSubscription => {
      const b = bookRef.current;
      const key = spreadKey(pageIndex);
      if (!readyRef.current || !b) {
        return { fromCache: false, promise: Promise.resolve(''), unsubscribe: () => {} };
      }

      const cached = cacheRef.current.get(key);
      if (cached) {
        return { fromCache: true, promise: Promise.resolve(cached), unsubscribe: () => {} };
      }

      const existing = streamsRef.current.get(key);
      if (existing) {
        if (onSentence) {
          for (const s of existing.sentences) onSentence(s);
          existing.listeners.add(onSentence);
        }
        return {
          fromCache: false,
          promise: existing.promise,
          unsubscribe: () => {
            if (onSentence) existing.listeners.delete(onSentence);
          },
        };
      }

      const chunk = spreadText(pageIndex);
      if (!chunk) {
        return { fromCache: true, promise: Promise.resolve(''), unsubscribe: () => {} };
      }

      const prevKey = spreadKey(pageIndex - stepRef.current);
      const continuation =
        pageIndex >= stepRef.current ? (cacheRef.current.get(prevKey) ?? '').slice(-600) : '';

      const controller = new AbortController();
      const epoch = epochRef.current;
      const listeners = new Set<(sentence: string) => void>();
      if (onSentence) listeners.add(onSentence);

      const entry: ActiveStream = {
        text: '',
        sentences: [],
        listeners,
        promise: Promise.resolve(''),
        priority,
        controller,
      };

      const promise = summarizeChunkStream({
        title: b.title ?? '',
        author: b.author,
        chunk: chunk.slice(0, 9000),
        continuation,
        priority,
        signal: controller.signal,
        onDelta: (_delta, accumulated) => {
          if (epochRef.current !== epoch || controller.signal.aborted) return;
          entry.text = accumulated;
          if (entry.priority === 'high') {
            setLiveStream({ key, text: accumulated });
          }
        },
        onSentence: (sentence) => {
          if (epochRef.current !== epoch || controller.signal.aborted) return;
          entry.sentences.push(sentence);
          for (const fn of entry.listeners) fn(sentence);
        },
      })
        .then((finalText) => {
          if (epochRef.current !== epoch || controller.signal.aborted) return '';
          cacheRef.current.set(key, finalText);
          persistSpread(b.id, key, finalText);
          setLiveStream((cur) => (cur?.key === key ? null : cur));
          bumpCache();
          return finalText;
        })
        .catch((err) => {
          if (epochRef.current === epoch) {
            if (!controller.signal.aborted) failedRef.current.add(key);
            setLiveStream((cur) => (cur?.key === key ? null : cur));
          }
          throw err;
        })
        .finally(() => {
          if (streamsRef.current.get(key) === entry) {
            streamsRef.current.delete(key);
          }
        });

      entry.promise = promise;
      streamsRef.current.set(key, entry);

      return {
        fromCache: false,
        promise,
        unsubscribe: () => {
          if (onSentence) entry.listeners.delete(onSentence);
        },
      };
    },
    [spreadKey, spreadText, bumpCache]
  );

  /** Subscribe to (or start) a real-time summary stream for the displayed spread. */
  const subscribeSummaryStream = useCallback(
    (
      pageIndex: number,
      opts?: { retry?: boolean; onSentence?: (sentence: string) => void }
    ): SummaryStreamSubscription => {
      const key = spreadKey(pageIndex);
      if (opts?.retry) {
        failedRef.current.delete(key);
      }
      const existing = streamsRef.current.get(key);
      if (existing) {
        existing.priority = 'high';
        if (existing.text) setLiveStream({ key, text: existing.text });
      }
      return startStream(pageIndex, 'high', opts?.onSentence);
    },
    [spreadKey, startStream]
  );

  /** Promise-returning helper (kept concise for simple callers/tests). */
  const getSummaryText = useCallback(
    (pageIndex: number, opts?: { retry?: boolean }): Promise<string> => {
      return subscribeSummaryStream(pageIndex, opts).promise;
    },
    [subscribeSummaryStream]
  );

  /** Silently prefetch only the single next spread after the current one finishes. */
  const prefetchNext = useCallback(
    (pageIndex: number) => {
      if (!readyRef.current) return;
      const next = pageIndex + stepRef.current;
      if (next >= pagesRef.current.length) return;
      const nextKey = spreadKey(next);
      if (
        cacheRef.current.has(nextKey) ||
        streamsRef.current.has(nextKey) ||
        failedRef.current.has(nextKey)
      ) {
        return;
      }
      void startStream(next, 'low').promise.catch(() => undefined);
    },
    [spreadKey, startStream]
  );

  const peekSummaryText = useCallback(
    (pageIndex: number): string | undefined => {
      void cacheVersion;
      return cacheRef.current.get(spreadKey(pageIndex));
    },
    [cacheVersion, spreadKey]
  );

  const getStreamingText = useCallback(
    (pageIndex: number): string => {
      const key = spreadKey(pageIndex);
      if (liveStream && liveStream.key === key) return liveStream.text;
      return '';
    },
    [liveStream, spreadKey]
  );

  return {
    getSummaryText,
    subscribeSummaryStream,
    prefetchNext,
    focusSpread,
    peekSummaryText,
    getStreamingText,
    spreadStep: step,
  };
}
