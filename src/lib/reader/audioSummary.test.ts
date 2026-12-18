import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

interface HookHarness<T> {
  result: () => T;
  rerender: (nextProps?: unknown) => void;
  unmount: () => void;
}

const hookState = {
  cursor: 0,
  slots: [] as unknown[],
  effects: [] as Array<{ fn: () => void | (() => void); deps?: unknown[]; cleanup?: () => void; index: number }>,
  pendingEffects: [] as number[],
};

function depsChanged(prev: unknown[] | undefined, next: unknown[] | undefined): boolean {
  if (!prev || !next) return true;
  if (prev.length !== next.length) return true;
  for (let i = 0; i < prev.length; i++) {
    if (!Object.is(prev[i], next[i])) return true;
  }
  return false;
}

vi.mock('react', async () => {
  return {
    useState: (init: unknown) => {
      const i = hookState.cursor++;
      if (!(i in hookState.slots)) {
        hookState.slots[i] = typeof init === 'function' ? (init as () => unknown)() : init;
      }
      const setState = (next: unknown) => {
        const cur = hookState.slots[i];
        hookState.slots[i] = typeof next === 'function' ? (next as (c: unknown) => unknown)(cur) : next;
      };
      return [hookState.slots[i], setState];
    },
    useRef: (init: unknown) => {
      const i = hookState.cursor++;
      if (!(i in hookState.slots)) {
        hookState.slots[i] = { current: init };
      }
      return hookState.slots[i];
    },
    useCallback: (fn: unknown, deps?: unknown[]) => {
      const i = hookState.cursor++;
      const prev = hookState.slots[i] as { fn: unknown; deps?: unknown[] } | undefined;
      if (!prev || depsChanged(prev.deps, deps)) {
        hookState.slots[i] = { fn, deps };
      }
      return (hookState.slots[i] as { fn: unknown }).fn;
    },
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
      const i = hookState.cursor++;
      const prev = hookState.slots[i] as { deps?: unknown[]; cleanup?: () => void } | undefined;
      if (!prev || depsChanged(prev.deps, deps)) {
        hookState.slots[i] = { deps, cleanup: prev?.cleanup };
        hookState.pendingEffects.push(i);
        hookState.effects[i] = { fn, deps, cleanup: prev?.cleanup, index: i };
      }
    },
  };
});

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = async (ticks = 12) => {
  for (let i = 0; i < ticks; i++) {
    await Promise.resolve();
  }
};

const mockSummarizeStream = vi.fn();
vi.mock('@/lib/ai/nimSummary', () => ({
  summarizeChunkStream: (...args: unknown[]) => mockSummarizeStream(...args),
}));

const audioState = {
  prepareCalls: [] as Array<{ text: string; voice: string; speed: number; priority?: string }>,
  played: [] as string[],
  streamedSentences: [] as string[],
  stoppedCount: 0,
  onEnded: null as (() => void) | null,
  playTextImpl: async (
    text: string,
    _voice: string,
    _speed: number,
    options?: { isCancelled?: () => boolean; onFirstChunkReady?: () => void }
  ) => {
    if (options?.isCancelled?.()) return;
    options?.onFirstChunkReady?.();
    if (options?.isCancelled?.()) return;
    audioState.played.push(text);
  },
  beginStreamImpl: (
    _voice: string,
    _speed: number,
    options?: { isCancelled?: () => boolean; onFirstChunkReady?: () => void }
  ) => {
    let firstFired = false;
    let finished = false;
    const queued: string[] = [];
    const d = deferred<void>();
    return {
      push: (sentence: string) => {
        if (finished || options?.isCancelled?.()) return;
        audioState.streamedSentences.push(sentence);
        queued.push(sentence);
        if (!firstFired) {
          firstFired = true;
          options?.onFirstChunkReady?.();
        }
        audioState.played.push(sentence);
      },
      finish: () => {
        finished = true;
        d.resolve();
      },
      done: d.promise,
    };
  },
};

vi.mock('@/lib/reader/pageAudio', () => ({
  pageAudio: {
    prepare: (text: string, voice: string, speed: number, priority?: string) => {
      audioState.prepareCalls.push({ text, voice, speed, priority });
      return Promise.resolve(Float32Array.from([1]));
    },
    playText: (
      text: string,
      voice: string,
      speed: number,
      options?: { isCancelled?: () => boolean; onFirstChunkReady?: () => void }
    ) => audioState.playTextImpl(text, voice, speed, options),
    beginStream: (
      voice: string,
      speed: number,
      options?: { isCancelled?: () => boolean; onFirstChunkReady?: () => void }
    ) => audioState.beginStreamImpl(voice, speed, options),
    stop: () => {
      audioState.stoppedCount++;
    },
    setOnEnded: (fn: (() => void) | null) => {
      audioState.onEnded = fn;
    },
    warm: () => {},
    setPlaybackSpeed: () => {},
  },
}));

function makePages(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    paragraphs: [`Page ${i} content marker P${i}.`],
  }));
}

function mountHook<P, R>(hook: (props: P) => R, initialProps: P): HookHarness<R> {
  let props = initialProps;
  let lastResult!: R;
  const runEffects = () => {
    const queue = hookState.pendingEffects.splice(0);
    for (const idx of queue) {
      const entry = hookState.effects[idx];
      if (!entry) continue;
      entry.cleanup?.();
      const cleanup = entry.fn();
      (hookState.slots[idx] as { cleanup?: () => void }).cleanup =
        typeof cleanup === 'function' ? cleanup : undefined;
    }
  };
  const render = () => {
    hookState.cursor = 0;
    lastResult = hook(props);
    runEffects();
  };
  render();
  return {
    result: () => lastResult,
    rerender: (nextProps?: unknown) => {
      if (nextProps !== undefined) props = nextProps as P;
      render();
    },
    unmount: () => {
      for (const s of hookState.slots) {
        if (s && typeof s === 'object' && 'cleanup' in s && typeof (s as { cleanup?: () => void }).cleanup === 'function') {
          (s as { cleanup: () => void }).cleanup();
        }
      }
    },
  };
}

function resetHooks() {
  hookState.cursor = 0;
  hookState.slots = [];
  hookState.effects = [];
  hookState.pendingEffects = [];
}

function makeStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => map.set(k, v),
    removeItem: (k: string) => map.delete(k),
  };
}

import { useBookVoice } from '@/lib/reader/useBookVoice';
import { useSpreadSummaries } from '@/lib/reader/useSpreadSummaries';

const sampleBook = {
  id: 'pg-test',
  title: 'Test Book',
  author: 'Tester',
  coverUrl: '',
  rating: 0,
  reviewsCount: 0,
  price: 0,
  isKindleUnlimited: false,
  spineWidth: 0.2,
  genre: 'Classic Literature',
  gutenbergId: 999999,
};

beforeEach(() => {
  resetHooks();
  const ls = makeStorage();
  // @ts-expect-error test stub
  globalThis.localStorage = ls;
  // @ts-expect-error test stub
  globalThis.window = { localStorage: ls };
  mockSummarizeStream.mockReset();
  audioState.prepareCalls = [];
  audioState.played = [];
  audioState.streamedSentences = [];
  audioState.stoppedCount = 0;
  audioState.onEnded = null;
  audioState.playTextImpl = async (text, _v, _s, options) => {
    if (options?.isCancelled?.()) return;
    options?.onFirstChunkReady?.();
    if (options?.isCancelled?.()) return;
    audioState.played.push(text);
  };
});

afterEach(() => {
  vi.useRealTimers();
});

function mountReader(pages = makePages(20), ready = true, step = 2) {
  const advanced: number[] = [];
  const harness = mountHook(
    (p: { pages: ReturnType<typeof makePages>; ready: boolean; step: number }) => {
      const summaries = useSpreadSummaries(p.pages, sampleBook, { ready: p.ready, step: p.step });
      const voice = useBookVoice({
        pages: p.pages,
        step: p.step,
        voice: 'expr-voice-3-f',
        speed: 1,
        subscribeSummaryStream: summaries.subscribeSummaryStream,
        prefetchNextSummary: summaries.prefetchNext,
        getSummaryText: summaries.getSummaryText,
      });
      return { summaries, voice };
    },
    { pages, ready, step }
  );
  harness.result().voice.rememberBook(sampleBook.id);
  harness.result().voice.setOnAdvance((n) => advanced.push(n));
  return { harness, advanced };
}

describe('Real-time displayed-spread TTS + Summary simulation', () => {
  it('1. Summarizes exact displayed spread (pages 2-3, NOT a 6-page chunk)', async () => {
    mockSummarizeStream.mockImplementation(async (args: { chunk: string; onSentence?: (s: string) => void }) => {
      const out = `SUM:${args.chunk}`;
      args.onSentence?.(out);
      return out;
    });
    const { harness } = mountReader();

    const text = await harness.result().summaries.getSummaryText(2);
    expect(text).toContain('Page 2 content');
    expect(text).toContain('Page 3 content');
    expect(text).not.toContain('Page 0 content');
    expect(text).not.toContain('Page 4 content');
  });

  it('2. Summary audio speaks sentence 1 BEFORE sentence 2 finishes streaming', async () => {
    const doneDeferred = deferred<string>();
    let emitSentence!: (s: string) => void;
    mockSummarizeStream.mockImplementation(
      (args: { chunk: string; onSentence?: (s: string) => void; onDelta?: (d: string, full: string) => void }) => {
        if (!args.chunk.startsWith('Page 0 ')) return Promise.resolve('PREFETCH:2');
        emitSentence = (s: string) => {
          args.onDelta?.(s, s);
          args.onSentence?.(s);
        };
        return doneDeferred.promise;
      }
    );
    const { harness } = mountReader();

    harness.result().voice.toggle('summary', 0);
    await flush(4);
    expect(audioState.streamedSentences).toEqual([]);

    emitSentence('First sentence completes early.');
    await flush(4);
    expect(audioState.streamedSentences).toEqual(['First sentence completes early.']);
    expect(audioState.played).toEqual(['First sentence completes early.']);

    emitSentence('Second sentence arrives while first speaks.');
    doneDeferred.resolve('First sentence completes early. Second sentence arrives while first speaks.');
    await flush(8);
    expect(audioState.played).toEqual([
      'First sentence completes early.',
      'Second sentence arrives while first speaks.',
    ]);
  });

  it('3. Summary button in-flight + Summary audio tapped shares ONE stream and fans out sentences', async () => {
    const doneDeferred = deferred<string>();
    let emit!: (s: string) => void;
    mockSummarizeStream.mockImplementation(
      (args: { chunk: string; onSentence?: (s: string) => void }) => {
        if (!args.chunk.startsWith('Page 0 ')) return Promise.resolve('PREFETCH:2');
        emit = (s: string) => args.onSentence?.(s);
        return doneDeferred.promise;
      }
    );
    const { harness } = mountReader();

    const uiPromise = harness.result().summaries.subscribeSummaryStream(0).promise;
    emit('Opening sentence already emitted.');
    harness.result().voice.toggle('summary', 0);
    await flush(4);

    const page0Calls = mockSummarizeStream.mock.calls.filter(([arg]) =>
      (arg as { chunk: string }).chunk.startsWith('Page 0 ')
    );
    expect(page0Calls).toHaveLength(1);
    expect(audioState.played).toEqual(['Opening sentence already emitted.']);

    emit('Follow-up sentence.');
    doneDeferred.resolve('Opening sentence already emitted. Follow-up sentence.');
    expect(await uiPromise).toContain('Follow-up sentence.');
    await flush(6);
    expect(audioState.played).toEqual([
      'Opening sentence already emitted.',
      'Follow-up sentence.',
    ]);
  });

  it('4. Switching from streaming Summary to Full Book cancels stale summary sentences', async () => {
    const doneDeferred = deferred<string>();
    let emit!: (s: string) => void;
    mockSummarizeStream.mockImplementation((args: { onSentence?: (s: string) => void }) => {
      emit = (s: string) => args.onSentence?.(s);
      return doneDeferred.promise;
    });
    const { harness } = mountReader();

    harness.result().voice.toggle('summary', 0);
    await flush(4);
    harness.result().voice.toggle('full', 4);
    await flush(6);
    expect(audioState.played).toEqual(['Page 4 content marker P4. Page 5 content marker P5.']);

    emit('STALE SUMMARY SENTENCE.');
    doneDeferred.resolve('STALE SUMMARY SENTENCE.');
    await flush(6);
    expect(audioState.played).toHaveLength(1);
    expect(audioState.streamedSentences).toEqual([]);
  });

  it('5. Summary auto-advance moves by spread step (0 -> 2 -> 4)', async () => {
    mockSummarizeStream.mockImplementation(async (args: { chunk: string; onSentence?: (s: string) => void }) => {
      const out = `SUM:${args.chunk.slice(0, 12)}`;
      args.onSentence?.(out);
      return out;
    });
    const { harness, advanced } = mountReader();

    harness.result().voice.toggle('summary', 0);
    await flush(8);
    audioState.onEnded?.();
    await flush(8);

    expect(advanced).toEqual([2]);
    expect(audioState.played[1]).toContain('SUM:Page 2');
  });

  it('6. Pressing Play on displayed page 12 plays spread 12-13, NOT stale saved page 0', async () => {
    mockSummarizeStream.mockImplementation(async (args: { chunk: string; onSentence?: (s: string) => void }) => {
      const out = `SUM:${args.chunk.slice(0, 12)}`;
      args.onSentence?.(out);
      return out;
    });
    localStorage.setItem(`bibliotheca:voice:${sampleBook.id}:full:page`, '0');
    localStorage.setItem(`bibliotheca:voice:${sampleBook.id}:summary:page`, '0');
    const { harness } = mountReader();

    harness.result().voice.toggle('full', 12);
    await flush(6);
    expect(audioState.played[0]).toContain('Page 12 content');

    harness.result().voice.toggle('summary', 12);
    await flush(6);
    expect(audioState.played[1]).toContain('SUM:Page 12');
  });

  it('7. Flipping pages while Summary plays snaps immediately to new spread and aborts stale stream', async () => {
    const signals: AbortSignal[] = [];
    mockSummarizeStream.mockImplementation((args: { chunk: string; signal?: AbortSignal; onSentence?: (s: string) => void }) => {
      if (args.signal) signals.push(args.signal);
      if (args.chunk.startsWith('Page 0 ')) {
        return new Promise<string>(() => {}); // never resolves unless aborted
      }
      const out = `SUM:${args.chunk.slice(0, 12)}`;
      args.onSentence?.(out);
      return Promise.resolve(out);
    });
    const { harness } = mountReader();

    harness.result().voice.toggle('summary', 0);
    await flush(4);
    harness.result().summaries.focusSpread(10);
    harness.result().voice.syncTo(10);
    await flush(8);

    expect(signals[0]?.aborted).toBe(true);
    expect(audioState.played[0]).toContain('SUM:Page 10');
  });

  it('8. Single-page (step=1) and spread (step=2) caches never collide', async () => {
    mockSummarizeStream.mockImplementation(async (args: { chunk: string }) => `LEN:${args.chunk.length}`);
    const { harness } = mountReader(makePages(10), true, 1);

    const single = await harness.result().summaries.getSummaryText(0);
    harness.rerender({ pages: makePages(10), ready: true, step: 2 });
    const spread = await harness.result().summaries.getSummaryText(0);

    expect(single).not.toBe(spread);
    expect(mockSummarizeStream).toHaveBeenCalledTimes(2);
  });

  it('9. Failed stream surfaces error on voice state and retry recovers', async () => {
    mockSummarizeStream.mockRejectedValueOnce(new Error('NIM 502'));
    mockSummarizeStream.mockImplementation(async (args: { chunk: string; onSentence?: (s: string) => void }) => {
      const out = `OK:${args.chunk.slice(0, 12)}`;
      args.onSentence?.(out);
      return out;
    });
    const { harness } = mountReader();

    harness.result().voice.toggle('summary', 0);
    await flush(8);
    harness.rerender();
    expect(harness.result().voice.state.status).toBe('idle');
    expect(harness.result().voice.state.error).toMatch(/NIM 502/);

    harness.result().voice.toggle('summary', 0);
    await flush(8);
    harness.rerender();
    expect(harness.result().voice.state.error).toBe('');
    expect(audioState.played[0]).toContain('OK:Page 0');
  });

  it('10. Persisted v2 spread summaries hydrate from localStorage across remounts', async () => {
    mockSummarizeStream.mockImplementation(async (args: { chunk: string }) => `CACHED:${args.chunk.slice(0, 12)}`);
    const first = mountReader();
    expect(await first.harness.result().summaries.getSummaryText(4)).toContain('CACHED:Page 4');
    first.harness.unmount();

    resetHooks();
    mockSummarizeStream.mockReset();
    const second = mountReader();
    await flush(6);
    second.harness.rerender();
    expect(second.harness.result().summaries.peekSummaryText(4)).toContain('CACHED:Page 4');
    expect(mockSummarizeStream).not.toHaveBeenCalled();
  });

  it('11. Pause -> flip -> resume plays new displayed page and keeps auto-advance alive', async () => {
    const { harness, advanced } = mountReader();
    harness.result().voice.toggle('full', 0);
    await flush(6);
    harness.result().voice.toggle('full', 0); // pause
    harness.result().voice.syncTo(8); // flip while paused
    harness.result().voice.toggle('full', 8); // resume
    await flush(6);

    expect(audioState.played[1]).toContain('Page 8 content');
    audioState.onEnded?.();
    await flush(6);
    expect(advanced).toEqual([10]);
  });

  it('12. Placeholder pages (ready=false) suppress summary calls until ready=true', async () => {
    mockSummarizeStream.mockImplementation(async (args: { chunk: string }) => `SUM:${args.chunk.slice(0, 12)}`);
    const { harness } = mountReader([{ paragraphs: ['Loading...'] }], false);

    harness.result().summaries.prefetchNext(0);
    expect(await harness.result().summaries.getSummaryText(0)).toBe('');
    expect(mockSummarizeStream).not.toHaveBeenCalled();

    harness.rerender({ pages: makePages(10), ready: true, step: 2 });
    expect(await harness.result().summaries.getSummaryText(0)).toContain('SUM:Page 0');
    expect(mockSummarizeStream).toHaveBeenCalledTimes(1);
  });

  it('13. Promoting an in-flight low-priority prefetch immediately exposes buffered streaming text', async () => {
    let finishPrefetch!: (text: string) => void;
    let pushDelta!: (delta: string, acc: string) => void;
    mockSummarizeStream.mockImplementation((args: { onDelta?: (d: string, a: string) => void }) => {
      pushDelta = (d, a) => args.onDelta?.(d, a);
      return new Promise<string>((resolve) => {
        finishPrefetch = resolve;
      });
    });
    const { harness } = mountReader();

    harness.result().summaries.prefetchNext(0); // prefetches page 2 at low priority
    pushDelta('Buffered ', 'Buffered first words');
    harness.rerender();
    expect(harness.result().summaries.getStreamingText(2)).toBe('');

    const sub = harness.result().summaries.subscribeSummaryStream(2);
    harness.rerender();
    expect(harness.result().summaries.getStreamingText(2)).toBe('Buffered first words');

    finishPrefetch('Buffered first words and end.');
    expect(await sub.promise).toBe('Buffered first words and end.');
    expect(mockSummarizeStream).toHaveBeenCalledTimes(1);
  });

  it('14. Switching books aborts the previous stream and isolates cached summaries per book', async () => {
    const signals: AbortSignal[] = [];
    mockSummarizeStream.mockImplementation((args: { title: string; signal?: AbortSignal }) => {
      if (args.signal) signals.push(args.signal);
      if (args.title === 'Book B') return Promise.resolve('Book B opening summary.');
      return new Promise<string>(() => {});
    });

    const bookA = { ...sampleBook, id: 'book-a', title: 'Book A' };
    const bookB = { ...sampleBook, id: 'book-b', title: 'Book B' };
    const harness = mountHook(
      (p: { book: typeof bookA }) => useSpreadSummaries(makePages(10), p.book, { ready: true, step: 2 }),
      { book: bookA }
    );

    const pA = harness.result().subscribeSummaryStream(0).promise;
    harness.rerender({ book: bookB });
    await flush(4);
    expect(signals[0]?.aborted).toBe(true);

    const sumB = await harness.result().getSummaryText(0);
    await flush(4);
    harness.rerender();
    expect(sumB).toBe('Book B opening summary.');
    expect(harness.result().peekSummaryText(0)).toBe('Book B opening summary.');
    void pA;
  });
});
