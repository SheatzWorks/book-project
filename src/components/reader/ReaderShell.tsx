'use client';

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  BookOpen,
  FileText,
  Play,
  Pause,
  Volume2,
  List,
  Search,
  X,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Loader2,
  PanelRight,
} from 'lucide-react';
import type { BookItem } from '@/types/book';
import { resolveBook } from '@/lib/reader/resolveBook';
import { useGutenbergPages } from '@/lib/useGutenbergPages';
import {
  OpenBook3D,
  readingCameraPlacement,
  BOOK_PAGE_WIDTH,
  READING_BOOK_Z,
  SINGLE_PAGE_MAX_WIDTH,
} from '@/components/books/OpenBook3D';
import { useBookVoice } from '@/lib/reader/useBookVoice';
import { useSpreadSummaries } from '@/lib/reader/useSpreadSummaries';
import { loadReadingPosition, saveReadingPosition } from '@/lib/readingProgress';
import { readReaderHandoff } from '@/lib/readerHandoff';

type PanelTab = 'summary' | 'contents' | 'search';

/**
 * Camera rig for the reading stage: frames the open spread (or the single
 * page on narrow stages) with head-room for the control bars, exactly like
 * the storefront stage does. Lerps so mode switches and resizes glide.
 */
function ReadingCamera({ singlePage }: { singlePage: boolean }) {
  useFrame((state, delta) => {
    const fov = (state.camera as THREE.PerspectiveCamera).fov ?? 50;
    const target = readingCameraPlacement(state.size.width, state.size.height, fov, singlePage);
    const lerp = Math.min(delta * 5, 1);
    state.camera.position.x = THREE.MathUtils.lerp(state.camera.position.x, target.x, lerp);
    state.camera.position.y = THREE.MathUtils.lerp(state.camera.position.y, target.y, lerp);
    state.camera.position.z = THREE.MathUtils.lerp(state.camera.position.z, target.z, lerp);
    state.camera.lookAt(singlePage ? BOOK_PAGE_WIDTH / 2 : 0, 0, READING_BOOK_Z);
  });
  return null;
}

export default function ReaderShell({ id }: { id: string }) {
  const router = useRouter();
  const [book, setBook] = useState<BookItem | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [mode, setMode] = useState<'3d' | 'pdf'>('3d');
  const [page, setPage] = useState(0);
  const [showPanel, setShowPanel] = useState(false);
  const [panelTab, setPanelTab] = useState<PanelTab>('summary');
  const [query, setQuery] = useState('');
  const [speed, setSpeed] = useState(1);
  // Narrow stage: the 3D volume reads one page at a time (step of 1).
  const [singlePage, setSinglePage] = useState(false);
  // 3D page-turn signals: relative flips from the bar / auto-advance, and
  // absolute jumps from the contents list and search results. Nonces let the
  // same direction fire twice.
  const [spreadNav, setSpreadNav] = useState<{ dir: number; nonce: number } | null>(null);
  const [gotoPage, setGotoPage] = useState<{ page: number; nonce: number } | null>(null);

  // Resolve the volume; a snapshot handed over from the storefront covers
  // ids that cannot be re-resolved server-side (Open Library search finds).
  useEffect(() => {
    let cancelled = false;
    resolveBook(id)
      .then((resolved) => {
        if (cancelled) return;
        if (resolved) {
          setBook(resolved);
          return;
        }
        const handed = readReaderHandoff(id);
        if (handed) setBook(handed);
        else setNotFound(true);
      })
      .catch(() => {
        if (!cancelled) setNotFound(true);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  // Default the side panel open on wide screens (deferred out of the effect
  // body so hydration stays clean).
  useEffect(() => {
    const t = setTimeout(() => setShowPanel(window.innerWidth >= 1024), 0);
    return () => clearTimeout(t);
  }, []);

  const { pages, realPending } = useGutenbergPages(book);
  const pagesReady =
    Boolean(book) &&
    !realPending &&
    pages.length > 0 &&
    pages[0]?.chapterHeading !== 'Loading' &&
    pages[0]?.chapterHeading !== 'Full text unavailable';
  const [positionRestored, setPositionRestored] = useState(false);
  const total = pages.length;
  // 3D spread shows two facing pages; the single-page stage and the PDF view
  // keep the two-page step in PDF, one page when the 3D stage is narrow.
  const pageStep = mode === '3d' && singlePage ? 1 : 2;
  const lastCursor = total > 0 ? Math.max(0, total - pageStep) : 0;

  // Measure the reading stage so the 3D volume can drop to one page on
  // narrow viewports (a squeezed spread renders ~8px type there).
  const mainRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = mainRef.current;
    if (!el || !book || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 0;
      setSinglePage(w > 0 && w < SINGLE_PAGE_MAX_WIDTH);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [book]);

  // Resume where this volume was left off (or where a shared link points).
  // Deferred one tick so the effect body never sets state synchronously.
  const restoredForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!book || restoredForRef.current === book.id) return;
    restoredForRef.current = book.id;
    const bookId = book.id;
    let done = false;
    const t = setTimeout(() => {
      done = true;
      const wanted = Number(new URLSearchParams(window.location.search).get('page'));
      if (Number.isFinite(wanted) && wanted > 1) {
        const target = Math.floor(wanted) - 1;
        setPage(target);
        // Forward deep-link target into OpenBook3D (it otherwise boots from
        // the saved bookmark instead of the query param).
        setGotoPage((prev) => ({ page: target, nonce: (prev?.nonce ?? 0) + 1 }));
      } else {
        const saved = loadReadingPosition(bookId);
        if (saved > 0) setPage(saved);
      }
      setPositionRestored(true);
    }, 0);
    return () => {
      clearTimeout(t);
      // Allow React StrictMode's second mount pass to reschedule the restore.
      if (!done && restoredForRef.current === bookId) {
        restoredForRef.current = null;
      }
    };
  }, [book]);

  // Persist the page being read. Skipped while restoring or while the text is
  // still a one-page placeholder — either would erase the saved bookmark.
  useEffect(() => {
    if (!book || !positionRestored || pages.length < 2) return;
    saveReadingPosition(book.id, page);
  }, [book, page, positionRestored, pages.length]);

  // --- navigation ------------------------------------------------------
  // Manual navigation always cancels any pending voice self-advance flag so a
  // user turn is never mistaken for the voice's own move (matters in 3D, where
  // the flip the voice requested lands asynchronously). The ref is filled in
  // once the voice hook exists further down.
  const clearVoiceFlagRef = useRef<() => void>(() => {});

  const spreadNavSignal = useCallback((dir: number) => {
    setSpreadNav((prev) => ({ dir, nonce: (prev?.nonce ?? 0) + 1 }));
  }, []);

  const goNext = useCallback(() => {
    if (total === 0 || page >= lastCursor) return;
    clearVoiceFlagRef.current();
    if (mode === '3d') spreadNavSignal(1);
    else setPage(Math.min(lastCursor, page + pageStep));
  }, [total, page, lastCursor, mode, pageStep, spreadNavSignal]);

  const goPrev = useCallback(() => {
    if (page <= 0) return;
    clearVoiceFlagRef.current();
    if (mode === '3d') spreadNavSignal(-1);
    else setPage(Math.max(0, page - pageStep));
  }, [page, mode, pageStep, spreadNavSignal]);

  const jumpTo = useCallback(
    (target: number) => {
      const clamped = Math.min(Math.max(0, Math.floor(target)), Math.max(0, total - 1));
      clearVoiceFlagRef.current();
      if (mode === '3d') setGotoPage((prev) => ({ page: clamped, nonce: (prev?.nonce ?? 0) + 1 }));
      else setPage(clamped);
    },
    [mode, total]
  );

  // The 3D volume reports its cursor back (edge clicks, flip completion) —
  // keep the bar, the panel and the voice on the same page.
  const handleSpreadChange = useCallback((cursor: number) => {
    setPage((prev) => (prev === cursor ? prev : cursor));
  }, []);

  // Signals are consumed exactly once per mounted 3D volume; clear them when
  // the mode switches so a remounted volume never replays a stale flip.
  useEffect(() => {
    const t = setTimeout(() => {
      setSpreadNav(null);
      setGotoPage(null);
    }, 0);
    return () => clearTimeout(t);
  }, [mode]);

  // Keyboard page turns in the document view (the 3D volume listens itself).
  useEffect(() => {
    if (mode !== 'pdf') return;
    const onKey = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        goPrev();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, goNext, goPrev]);

  // --- voice + summary -------------------------------------------------
  // Exact displayed spread/page: summaries stream live via SSE and feed
  // sentences directly into KittenTTS as soon as sentence 1 completes.
  const {
    getSummaryText,
    subscribeSummaryStream,
    prefetchNext,
    focusSpread,
    peekSummaryText,
    getStreamingText,
  } = useSpreadSummaries(pages, book, { ready: pagesReady, step: pageStep });

  const voice = useBookVoice({
    pages,
    step: pageStep,
    voice: 'expr-voice-3-f',
    speed,
    subscribeSummaryStream,
    prefetchNextSummary: prefetchNext,
    getSummaryText,
  });

  // Pre-warm the TTS worker once the book text is ready so the first tap plays faster.
  const warmVoiceRef = useRef(voice.warm);
  useEffect(() => {
    warmVoiceRef.current = voice.warm;
  });
  useEffect(() => {
    if (pagesReady) warmVoiceRef.current();
  }, [pagesReady]);

  // Fill in the manual-navigation flag clearer now that the voice exists.
  useEffect(() => {
    clearVoiceFlagRef.current = voice.clearSelfAdvance;
  });

  // Remember which book is open so positions persist per volume.
  useEffect(() => {
    if (book) voice.rememberBook(book.id);
  }, [book, voice]);

  // Install the advance callback so both Full Book and Summary voices keep the
  // displayed page and summary panel locked to what is being spoken.
  useEffect(() => {
    voice.setOnAdvance((nextPage: number) => {
      const clamped = Math.min(lastCursor, Math.max(0, nextPage));
      if (mode === '3d') {
        if (clamped === page + pageStep) {
          spreadNavSignal(1);
        } else {
          setGotoPage((prev) => ({ page: clamped, nonce: (prev?.nonce ?? 0) + 1 }));
        }
      } else {
        setPage(clamped);
      }
    });
  }, [voice, mode, lastCursor, page, pageStep, spreadNavSignal]);

  // Keep the voice on the exact displayed page for both Full Book and Summary.
  const voiceSyncRef = useRef(voice.syncTo);
  const consumeRef = useRef(voice.consumeSelfAdvance);
  useEffect(() => {
    voiceSyncRef.current = voice.syncTo;
    consumeRef.current = voice.consumeSelfAdvance;
  });
  const lastSyncedPageRef = useRef(page);
  useEffect(() => {
    const prev = lastSyncedPageRef.current;
    lastSyncedPageRef.current = page;
    if (prev === page) return;
    if (consumeRef.current()) return;
    voiceSyncRef.current(page);
  }, [page]);

  // Real-time spread summary state for the exact displayed page(s).
  const [summaryState, setSummaryState] = useState<{ page: number; text: string; error: string; busy: boolean }>({
    page: -1,
    text: '',
    error: '',
    busy: false,
  });

  const lastSummaryKeyRef = useRef('');
  const summaryReqRef = useRef(0);
  const currentSpreadKey = `${page}:${pageStep}`;
  // During incremental Gutenberg pagination (FIRST = 24), a restored bookmark
  // or deep link can temporarily sit beyond pages.length. Wait until the
  // displayed page exists before locking lastSummaryKeyRef and fetching.
  const spreadLoaded = pagesReady && page < pages.length;
  useEffect(() => {
    lastSummaryKeyRef.current = '';
    return () => {
      lastSummaryKeyRef.current = '';
    };
  }, [book?.id, pagesReady, pageStep]);

  useEffect(() => {
    if (!book || !spreadLoaded || !positionRestored) return;
    focusSpread(page);
    if (lastSummaryKeyRef.current === currentSpreadKey) return;
    lastSummaryKeyRef.current = currentSpreadKey;

    if (peekSummaryText(page) !== undefined) {
      summaryReqRef.current++;
      prefetchNext(page);
      return;
    }

    const reqId = ++summaryReqRef.current;
    const targetPage = page;
    const targetKey = currentSpreadKey;
    queueMicrotask(() => {
      if (summaryReqRef.current !== reqId) return;
      setSummaryState({ page: targetPage, text: '', error: '', busy: true });
    });

    subscribeSummaryStream(targetPage).promise
      .then((text) => {
        if (summaryReqRef.current !== reqId) return;
        setSummaryState({ page: targetPage, text, error: '', busy: false });
        // Prefetch only the single next spread after the displayed spread completes.
        prefetchNext(targetPage);
      })
      .catch((err) => {
        if (summaryReqRef.current !== reqId) return;
        const msg = err instanceof Error ? err.message : 'Summary unavailable.';
        if (msg === 'Request cancelled.') {
          if (lastSummaryKeyRef.current === targetKey) lastSummaryKeyRef.current = '';
          return;
        }
        setSummaryState({ page: targetPage, text: '', error: msg, busy: false });
      });
  }, [page, pageStep, currentSpreadKey, book, spreadLoaded, positionRestored, focusSpread, peekSummaryText, subscribeSummaryStream, prefetchNext]);

  const summarizeSpread = useCallback(async () => {
    if (!book || !pagesReady) return;
    const reqId = ++summaryReqRef.current;
    const targetPage = page;
    setSummaryState({ page: targetPage, text: '', error: '', busy: true });
    try {
      const text = await subscribeSummaryStream(targetPage, { retry: true }).promise;
      if (summaryReqRef.current !== reqId) return;
      setSummaryState({ page: targetPage, text, error: '', busy: false });
      prefetchNext(targetPage);
    } catch (err) {
      if (summaryReqRef.current !== reqId) return;
      const msg = err instanceof Error ? err.message : 'Summary unavailable.';
      if (msg === 'Request cancelled.') return;
      setSummaryState({ page: targetPage, text: '', error: msg, busy: false });
    }
  }, [book, pagesReady, page, subscribeSummaryStream, prefetchNext]);

  // Derived display: cached -> live streaming tokens -> settled async state.
  const cachedNow = peekSummaryText(page);
  const streamingNow = getStreamingText(page);
  const pageMatches = summaryState.page === page;
  const summaryText =
    cachedNow !== undefined
      ? cachedNow
      : streamingNow
        ? streamingNow
        : pageMatches
          ? summaryState.text
          : '';
  const summaryError = cachedNow !== undefined ? '' : pageMatches ? summaryState.error : '';
  const summaryBusy =
    cachedNow === undefined &&
    !streamingNow &&
    ((pageMatches && summaryState.busy) || (spreadLoaded && positionRestored && !pageMatches && !summaryError));

  const chapters = useMemo(
    () =>
      pages
        .map((p, i) => ({ i, heading: p.chapterHeading }))
        .filter((c) => c.heading && c.heading !== 'Loading'),
    [pages]
  );

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle.length < 2) return [] as { i: number; snippet: string }[];
    const out: { i: number; snippet: string }[] = [];
    for (let i = 0; i < pages.length && out.length < 80; i++) {
      const text = (pages[i]?.paragraphs ?? []).join(' ');
      const at = text.toLowerCase().indexOf(needle);
      if (at < 0) continue;
      const from = Math.max(0, at - 40);
      out.push({
        i,
        snippet: `${from > 0 ? '…' : ''}${text.slice(from, at + needle.length + 60).replace(/\s+/g, ' ').trim()}…`,
      });
    }
    return out;
  }, [pages, query]);

  // --- render ----------------------------------------------------------
  if (notFound) {
    return (
      <div className="fixed inset-0 grid place-items-center bg-[#f7f2e7] text-[#2e261a] p-6 text-center">
        <div className="max-w-md">
          <h1 className="font-serif text-2xl mb-2">This volume is not on the shelf</h1>
          <p className="text-sm opacity-70 mb-5">
            The reader could not resolve “{id}”. Open a volume from the library instead.
          </p>
          <Link
            href="/"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-neutral-900 text-neutral-100 text-sm"
          >
            <ChevronLeft className="w-4 h-4" /> Back to the library
          </Link>
        </div>
      </div>
    );
  }

  if (!book) {
    return (
      <div className="fixed inset-0 grid place-items-center bg-[#f7f2e7] text-[#2e261a]">
        <span className="h-5 w-5 animate-spin rounded-full border-2 border-amber-600 border-t-transparent" />
      </div>
    );
  }

  const left = pages[page];
  const right = pages[page + 1];
  const spreadLabel =
    pageStep === 1
      ? `page ${page + 1}`
      : `pages ${page + 1}–${Math.min(page + pageStep, Math.max(total, 1))}`;

  return (
    <div className="fixed inset-0 flex flex-col bg-[#f7f2e7] text-[#241c10]">
      {/* top bar — identity, format switch, panel toggle */}
      <header className="flex items-center gap-3 px-4 h-14 border-b border-[#e3d8c1] bg-[#fbf7ec] shrink-0">
        <Link href="/" className="p-2 rounded-lg hover:bg-[#efe6d2]" aria-label="Back to the library">
          <ChevronLeft className="w-5 h-5" />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="font-serif truncate text-lg">{book.title}</h1>
          <p className="text-xs opacity-70 truncate">{book.author}</p>
        </div>
        <div className="flex rounded-full border border-[#d8cbb0] p-0.5 text-xs">
          <button
            onClick={() => setMode('3d')}
            className={`px-3 py-1 rounded-full flex items-center gap-1 cursor-pointer ${mode === '3d' ? 'bg-amber-500 text-white' : 'hover:bg-[#efe6d2]'}`}
            aria-pressed={mode === '3d'}
          >
            <BookOpen className="w-3.5 h-3.5" />3D
          </button>
          <button
            onClick={() => setMode('pdf')}
            className={`px-3 py-1 rounded-full flex items-center gap-1 cursor-pointer ${mode === 'pdf' ? 'bg-amber-500 text-white' : 'hover:bg-[#efe6d2]'}`}
            aria-pressed={mode === 'pdf'}
          >
            <FileText className="w-3.5 h-3.5" />PDF
          </button>
        </div>
        <button
          onClick={() => setShowPanel((s) => !s)}
          className={`p-2 rounded-lg border border-[#d8cbb0] cursor-pointer ${showPanel ? 'bg-amber-500/15 border-amber-500/40 text-amber-800' : 'hover:bg-[#efe6d2]'}`}
          aria-pressed={showPanel}
          aria-label="Toggle the reading panel"
          title="Summary, contents and search"
        >
          <PanelRight className="w-4 h-4" />
        </button>
      </header>

      <div className="flex-1 flex min-h-0">
        {/* the volume itself — controls never float over it */}
        <main ref={mainRef} className="flex-1 relative min-w-0">
          {mode === '3d' ? (
            <Canvas
              dpr={[1, 1.75]}
              camera={{ position: [0, 0.02, 7], fov: 50 }}
              gl={{ alpha: true, antialias: true }}
              style={{ background: 'transparent' }}
            >
              <ReadingCamera singlePage={singlePage} />
              <ambientLight intensity={1.2} />
              <directionalLight position={[2, 3, 4]} intensity={1.4} />
              <OpenBook3D
                book={book}
                onClose={() => router.push('/')}
                soundEnabled
                singlePage={singlePage}
                onSpreadChange={handleSpreadChange}
                spreadNav={spreadNav}
                gotoPage={gotoPage}
              />
            </Canvas>
          ) : (
            <div className="h-full overflow-auto flex items-start justify-center gap-6 p-8">
              {[left, right].map((p, k) =>
                p ? (
                  <article
                    key={k}
                    className="w-[520px] max-w-[92vw] min-h-[720px] bg-[#fbf9f4] border border-[#e5decb] shadow-xl p-10 text-[#1c1917] relative cursor-pointer"
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const x = e.clientX - rect.left;
                      // Left half of either page goes back; right half advances.
                      if (x < rect.width / 2) goPrev();
                      else goNext();
                    }}
                  >
                    {p.chapterHeading && (
                      <h2 className="font-serif text-2xl text-center mb-6">{p.chapterHeading}</h2>
                    )}
                    {p.paragraphs.map((t, i) => (
                      <p key={i} className="font-serif text-[17px] leading-[1.8] mb-4 text-justify">
                        {t}
                      </p>
                    ))}
                  </article>
                ) : null
              )}
            </div>
          )}
          {realPending && (
            <div className="absolute inset-0 grid place-items-center bg-[#f7f2e7]/70 text-sm text-[#5b4a2e]">
              Loading full text…
            </div>
          )}
        </main>

        {/* reading panel — summary, contents and search live beside the book */}
        {showPanel && (
          <aside className="w-[min(85vw,340px)] shrink-0 border-l border-[#e3d8c1] bg-[#fbf7ec] flex flex-col absolute inset-y-0 right-0 z-20 shadow-2xl lg:static lg:shadow-none">
            <div className="flex items-center border-b border-[#e3d8c1] text-xs shrink-0">
              {(
                [
                  ['summary', 'Summary', <Sparkles key="i" className="w-3.5 h-3.5" />],
                  ['contents', 'Contents', <List key="i" className="w-3.5 h-3.5" />],
                  ['search', 'Search', <Search key="i" className="w-3.5 h-3.5" />],
                ] as [PanelTab, string, React.ReactNode][]
              ).map(([tab, label, icon]) => (
                <button
                  key={tab}
                  onClick={() => setPanelTab(tab)}
                  className={`flex-1 flex items-center justify-center gap-1.5 px-2 py-2.5 cursor-pointer ${panelTab === tab ? 'text-amber-800 border-b-2 border-amber-500 font-medium' : 'text-[#6b5c42] hover:bg-[#efe6d2]'}`}
                  aria-pressed={panelTab === tab}
                >
                  {icon}
                  <span>{label}</span>
                </button>
              ))}
              <button
                onClick={() => setShowPanel(false)}
                className="p-2.5 text-[#6b5c42] hover:bg-[#efe6d2] cursor-pointer"
                aria-label="Close the reading panel"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-4 text-sm leading-relaxed">
              {panelTab === 'summary' && (
                <div className="flex flex-col gap-3">
                  <p className="text-xs font-mono uppercase tracking-wider text-[#8a7a5c]">
                    On this spread · {spreadLabel}
                  </p>
                  <button
                    onClick={summarizeSpread}
                    disabled={summaryBusy || !pagesReady}
                    className="self-start inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-500 text-white text-xs font-medium hover:bg-amber-600 disabled:opacity-50 cursor-pointer"
                  >
                    {summaryBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>Summarize</span>
                  </button>
                  {summaryError && (
                    <p className="text-xs text-red-700">{summaryError}</p>
                  )}
                  {summaryBusy && !summaryText ? (
                    <p className="flex items-center gap-2 opacity-70">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Writing the summary…
                    </p>
                  ) : (
                    <p className="font-serif text-[13.5px] leading-[1.85] text-[#2e261a]">
                      {summaryText || 'Press Summarize to write a summary of this spread.'}
                    </p>
                  )}
                </div>
              )}

              {panelTab === 'contents' && (
                <div className="flex flex-col gap-0.5">
                  {chapters.length === 0 && <p className="opacity-60">No chapter headings yet.</p>}
                  {chapters.map((c) => {
                    const isCurrent =
                      c.i <= page && !chapters.some((o) => o.i > c.i && o.i <= page);
                    return (
                      <button
                        key={`${c.i}-${c.heading}`}
                        onClick={() => jumpTo(c.i)}
                        className={`flex items-baseline justify-between gap-3 px-3 py-2 rounded-lg text-left text-[13px] cursor-pointer ${isCurrent ? 'bg-amber-500/15 text-amber-800 font-semibold' : 'hover:bg-[#efe6d2]'}`}
                      >
                        <span className="truncate font-serif">{c.heading}</span>
                        <span className="font-mono text-[10px] opacity-60 shrink-0">{c.i + 1}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {panelTab === 'search' && (
                <div className="flex flex-col gap-2">
                  <div className="relative">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                    <input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search inside this book"
                      aria-label="Search inside this book"
                      className="w-full pl-9 pr-3 py-2 rounded-full border border-[#d8cbb0] bg-white text-sm outline-none focus:border-amber-500"
                    />
                  </div>
                  {query.trim().length >= 2 && (
                    <p className="text-[11px] font-mono opacity-60">
                      {matches.length}
                      {matches.length >= 80 ? '+' : ''} pages with matches
                    </p>
                  )}
                  {matches.map((m) => (
                    <button
                      key={m.i}
                      onClick={() => jumpTo(m.i)}
                      className="flex items-baseline gap-2 px-2 py-2 rounded-lg text-left hover:bg-[#efe6d2] cursor-pointer"
                    >
                      <span className="font-mono text-[10px] text-amber-700 shrink-0 w-12">
                        p. {m.i + 1}
                      </span>
                      <span className="truncate font-serif text-xs">{m.snippet}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* bottom bar — playback and the page-changing strip, in their own space */}
      <footer className="h-16 shrink-0 border-t border-[#e3d8c1] bg-[#fbf7ec] flex items-center gap-3 px-4 overflow-x-auto">
        <button
          onClick={() => voice.toggle('full', page)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-amber-500 text-white hover:bg-amber-600 cursor-pointer disabled:opacity-60 text-sm font-medium"
          aria-label={
            voice.state.program === 'full' &&
            (voice.state.status === 'speaking' || voice.state.status === 'preparing')
              ? 'Pause the reading voice'
              : 'Listen to this book'
          }
          disabled={!pagesReady}
        >
          {voice.state.status === 'preparing' && voice.state.program === 'full' ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : voice.state.program === 'full' && voice.state.status === 'speaking' ? (
            <Pause className="w-4 h-4" />
          ) : (
            <Play className="w-4 h-4" />
          )}
          <span>Full Book</span>
        </button>
        <button
          onClick={() => voice.toggle('summary', page)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-blue-500 text-white hover:bg-blue-600 cursor-pointer disabled:opacity-60 text-sm font-medium"
          aria-label={
            voice.state.program === 'summary' &&
            (voice.state.status === 'speaking' || voice.state.status === 'preparing')
              ? 'Pause the summary voice'
              : 'Listen to the summary'
          }
          disabled={!pagesReady}
        >
          {voice.state.status === 'preparing' && voice.state.program === 'summary' ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : voice.state.program === 'summary' && voice.state.status === 'speaking' ? (
            <Pause className="w-4 h-4" />
          ) : (
            <Volume2 className="w-4 h-4" />
          )}
          <span>Summary</span>
        </button>
        {voice.state.error && (
          <span role="alert" className="text-xs text-red-700 truncate max-w-[220px]" title={voice.state.error}>
            {voice.state.error}
          </span>
        )}
        <Volume2 className="w-4 h-4 opacity-70 shrink-0" />
        <input
          type="range"
          min={0.5}
          max={2}
          step={0.05}
          value={speed}
          onChange={(e) => setSpeed(parseFloat(e.target.value))}
          className="w-24 accent-amber-600 shrink-0"
          aria-label="Reading speed"
        />
        <div className="flex items-center gap-1 ml-auto shrink-0">
          <button
            onClick={goPrev}
            disabled={page <= 0}
            className="p-2 rounded-lg hover:bg-[#efe6d2] disabled:opacity-30 cursor-pointer"
            aria-label="Previous page"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <span className="text-xs font-mono w-24 text-center" aria-live="polite">
            {total > 0 ? `${page + 1}–${Math.min(page + pageStep, total)} / ${total}` : '— / —'}
          </span>
          <button
            onClick={goNext}
            disabled={total === 0 || page >= lastCursor}
            className="p-2 rounded-lg hover:bg-[#efe6d2] disabled:opacity-30 cursor-pointer"
            aria-label="Next page"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      </footer>
    </div>
  );
}
