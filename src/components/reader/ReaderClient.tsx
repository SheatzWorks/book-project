'use client';

/**
 * The standalone reading experience at /read/[id].
 *
 * A volume opens HERE — never back at the top of the rotating storefront
 * carousel. Everything lives on one calm, dark surface:
 *  - Two switchable view modes: the interactive 3D volume and a clean
 *    PDF-style paginated document, sharing one reading cursor.
 *  - A video-player-style control bar drives the read-aloud engine: it reads
 *    the page on screen, pre-caches the NEXT page's audio while the current
 *    one plays, auto-turns the page when a page finishes, and pauses/resumes
 *    at the exact sample where it stopped.
 *  - A scrollable summary sidebar sits beside the book (never on top of it)
 *    and fills proportionally to the book's length, predictively starting
 *    with the section currently being read.
 *  - Contents (chapter list) and full-text search live in clean left drawers.
 */

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Canvas, useFrame } from '@react-three/fiber';
import {
  ArrowLeft,
  BookOpen,
  Check,
  FileText,
  Library,
  Link2,
  List,
  Loader2,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { BookItem } from '@/types/book';
import { REAL_CURATED_BOOKS } from '@/data/featuredBooks';
import type { PageContent } from '@/components/books/textures';
import { useGutenbergPages } from '@/lib/useGutenbergPages';
import { loadReadingPosition, saveReadingPosition } from '@/lib/readingProgress';
import { getKittenVoice } from '@/lib/ai/kittenClient';
import { KITTEN_VOICES, type KittenVoice } from '@/lib/ai/kittenVoices';
import { PageAudioEngine } from '@/lib/reader/pageAudio';
import {
  getBlockSummaryEngine,
  type BlockSummary,
} from '@/lib/reader/blockSummaries';
import {
  OpenBook3D,
  readingCameraPlacement,
  READING_BOOK_Z,
  SINGLE_PAGE_MAX_WIDTH,
} from '@/components/books/OpenBook3D';
import { PlayerBar, type PlaybackProgress, type PlayState } from './PlayerBar';
import { SummarySidebar, type SummaryVoiceState } from './SummarySidebar';

type ViewMode = '3d' | 'pdf';
type DrawerKind = 'toc' | 'search' | null;

const VOICE_PREF_KEY = 'bibliotheca:reader-voice';
const SPEED_PREF_KEY = 'bibliotheca:reader-speed';
const EMPTY_BLOCKS: BlockSummary[] = [];
const noopSubscribe = () => () => void 0;

/** Matches a catalog/shelf volume by storefront id or Gutenberg id. */
function matchesId(book: BookItem, id: string): boolean {
  return (
    book.id === id ||
    (book.gutenbergId !== undefined &&
      (`pg-${book.gutenbergId}` === id || String(book.gutenbergId) === id))
  );
}

function findLocalBook(id: string, extra: BookItem[]): BookItem | null {
  return (
    REAL_CURATED_BOOKS.find((b) => matchesId(b, id)) ??
    extra.find((b) => matchesId(b, id)) ??
    null
  );
}

/**
 * Camera rig for the reading stage — keeps the spread (or single page)
 * framed on any canvas size, exactly like the storefront reading stand.
 */
function ReadingStage({
  book,
  singlePage,
  spreadNav,
  gotoPage,
  onClose,
  onSpreadChange,
  onChaptersChange,
}: {
  book: BookItem;
  singlePage: boolean;
  spreadNav: { dir: number; nonce: number } | null;
  gotoPage: { page: number; nonce: number } | null;
  onClose: () => void;
  onSpreadChange: (cursor: number, total: number) => void;
  onChaptersChange: (chapters: { title: string; page: number }[]) => void;
}) {
  useFrame((state) => {
    const placement = readingCameraPlacement(
      state.size.width,
      state.size.height,
      44,
      singlePage
    );
    state.camera.position.set(placement.x, placement.y, placement.z);
    state.camera.lookAt(placement.x, 0.02, READING_BOOK_Z);
  });

  return (
    <OpenBook3D
      book={book}
      onClose={onClose}
      soundEnabled={false}
      singlePage={singlePage}
      onSpreadChange={onSpreadChange}
      spreadNav={spreadNav}
      gotoPage={gotoPage}
      onChaptersChange={onChaptersChange}
    />
  );
}

/** One paper sheet of the document (PDF-style) view. */
function DocSheet({
  page,
  book,
  isLeftPage,
}: {
  page: PageContent;
  book: BookItem;
  isLeftPage: boolean;
}) {
  return (
    <article
      className="w-[min(88vw,470px)] shrink-0 select-text rounded-sm border border-[#e5decb] bg-[#fbf9f4] px-7 py-8 text-[#1c1917] sm:px-9 sm:py-10 md:w-[520px]"
      style={{
        boxShadow: isLeftPage
          ? '-6px 6px 20px rgba(0,0,0,0.35), inset -8px 0 12px rgba(60,40,20,0.04)'
          : '6px 6px 20px rgba(0,0,0,0.35), inset 8px 0 12px rgba(60,40,20,0.04)',
        minHeight: 660,
      }}
    >
      <header className="flex items-center justify-between border-b border-neutral-300/80 pb-3 text-[11px] tracking-wider text-neutral-600">
        <span className="truncate uppercase">
          {isLeftPage ? book.title : page.chapterHeading || book.author}
        </span>
        <span className="font-mono text-[10px] text-neutral-500">FOLIO</span>
      </header>
      <div className="my-6 space-y-4">
        {page.chapterHeading && (
          <div className="my-4 text-center">
            <h2 className="text-xl font-serif font-bold tracking-tight text-[#111827] sm:text-2xl">
              {page.chapterHeading}
            </h2>
            <div className="mx-auto mt-2 h-0.5 w-16 bg-amber-600/60" />
          </div>
        )}
        {page.paragraphs.map((para, idx) => (
          <p
            key={idx}
            className={`font-serif text-[15px] leading-[1.75] text-neutral-800 sm:text-base ${
              idx === 0 && !page.chapterHeading ? 'indent-6' : ''
            }`}
          >
            {para}
          </p>
        ))}
      </div>
      <footer className="flex items-center justify-between border-t border-neutral-300/60 pt-3 font-serif text-xs text-neutral-500">
        <span>{isLeftPage ? page.pageNumber : ''}</span>
        <span className="font-mono text-[10px] uppercase tracking-widest text-neutral-400">
          {book.publishedYear ? `Edition ${book.publishedYear}` : 'Public Domain'}
        </span>
        <span>{!isLeftPage ? page.pageNumber : ''}</span>
      </footer>
    </article>
  );
}

export function ReaderClient({ bookId }: { bookId: string }) {
  const router = useRouter();

  // ---------- Book resolution ----------
  const [book, setBook] = useState<BookItem | null>(() =>
    typeof window === 'undefined' ? null : findLocalBook(bookId, [])
  );
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      if (typeof window === 'undefined') return;
      let local = findLocalBook(bookId, []);
      try {
        const stored = window.localStorage.getItem('bibliotheca_my_bookshelf');
        if (stored) {
          const shelf = JSON.parse(stored) as BookItem[];
          if (Array.isArray(shelf)) {
            local = local ?? shelf.find((b) => b && matchesId(b, bookId)) ?? null;
          }
        }
      } catch {
        // Ignore a corrupt shelf.
      }
      if (cancelled) return;
      if (local) {
        setBook(local);
        return;
      }
      const numeric = /^pg-(\d+)$/.exec(bookId)?.[1] ?? (/^\d+$/.test(bookId) ? bookId : null);
      if (!numeric) {
        setNotFound(true);
        return;
      }
      fetch(`/api/canon?id=${numeric}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { books?: BookItem[] } | null) => {
          if (cancelled) return;
          const hit = data?.books?.[0] ?? null;
          if (hit) setBook(hit);
          else setNotFound(true);
        })
        .catch(() => {
          if (!cancelled) setNotFound(true);
        });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [bookId]);

  // ---------- Text + pagination ----------
  const { pages, realPending } = useGutenbergPages(book);
  const pagesRef = useRef<PageContent[]>(pages);
  pagesRef.current = pages;
  const totalPages = pages.length;

  // ---------- View mode + drawers ----------
  const [mode, setMode] = useState<ViewMode>('3d');
  const [openDrawer, setOpenDrawer] = useState<DrawerKind>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  // ---------- Reading cursor ----------
  // 3D mode: OpenBook3D owns the cursor and reports it; jumps go through the
  // goto signal. Document mode: this component owns the cursor directly.
  const [docCursor, setDocCursor] = useState(0);
  const [spread, setSpread] = useState({ cursor: 0, total: 1 });
  const [spreadNav, setSpreadNav] = useState<{ dir: number; nonce: number } | null>(null);
  const [gotoSignal, setGotoSignal] = useState<{ page: number; nonce: number } | null>(null);
  const [mainWidth, setMainWidth] = useState(1024);

  const activeCursor = mode === '3d' ? spread.cursor : docCursor;
  const activeCursorRef = useRef(activeCursor);
  activeCursorRef.current = activeCursor;

  const singlePage3D = mainWidth <= SINGLE_PAGE_MAX_WIDTH;
  const docDouble = mainWidth >= 1000;
  const step = mode === '3d' ? (singlePage3D ? 1 : 2) : docDouble ? 2 : 1;

  const mainRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const node = mainRef.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width && width > 0) setMainWidth(width);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Boot parameters (shared link ?page=, saved bookmark) — read once.
  const bootRef = useRef<{ pageParam: number; gotoSent: boolean; docInit: boolean } | null>(null);
  if (bootRef.current === null && typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const rawPage = Number(params.get('page'));
    const initial = Number.isFinite(rawPage) && rawPage > 1 ? Math.floor(rawPage) - 1 : loadReadingPosition(bookId);
    bootRef.current = { pageParam: Math.max(0, initial), gotoSent: false, docInit: false };
  }

  // ---------- Read-aloud engine ----------
  const voiceRef = useRef<ReturnType<typeof getKittenVoice> | null>(null);
  const audioEngineRef = useRef<PageAudioEngine | null>(null);
  const playTokenRef = useRef(0);
  const playingPageRef = useRef(0);
  const resumeRef = useRef<{ page: number; offset: number } | null>(null);
  const [playState, setPlayState] = useState<PlayState>('idle');
  const [playerPage, setPlayerPage] = useState(0);
  const [hasResume, setHasResume] = useState(false);
  const [playError, setPlayError] = useState<string | null>(null);
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [voice, setVoice] = useState<KittenVoice>('expr-voice-3-f');
  const [speed, setSpeed] = useState(1);
  const playStateRef = useRef<PlayState>('idle');
  playStateRef.current = playState;
  const [summaryVoice, setSummaryVoice] = useState<SummaryVoiceState>('idle');

  // Every piece of mutable state the async playback loop needs, mirrored
  // into one ref that is refreshed on each render.
  const stateRef = useRef({ mode, step, autoAdvance, totalPages, pages, voice, speed });
  stateRef.current = { mode, step, autoAdvance, totalPages, pages, voice, speed };

  useEffect(() => {
    voiceRef.current = getKittenVoice();
    audioEngineRef.current = new PageAudioEngine('expr-voice-3-f', 1);
    // Restore saved preferences and the sidebar default on the next frame:
    // setState stays out of the synchronous effect body (no cascading render).
    const raf = window.requestAnimationFrame(() => {
      try {
        const savedVoice = window.localStorage.getItem(VOICE_PREF_KEY) as KittenVoice | null;
        const savedSpeed = Number(window.localStorage.getItem(SPEED_PREF_KEY));
        const validVoice = KITTEN_VOICES.some((v) => v.id === savedVoice) ? savedVoice : null;
        if (validVoice) setVoice(validVoice);
        if (Number.isFinite(savedSpeed) && savedSpeed >= 0.5 && savedSpeed <= 2) setSpeed(savedSpeed);
        stateRef.current = { ...stateRef.current, voice: validVoice ?? stateRef.current.voice, speed: Number.isFinite(savedSpeed) && savedSpeed >= 0.5 && savedSpeed <= 2 ? savedSpeed : 1 };
        audioEngineRef.current?.setVoiceOptions(stateRef.current.voice, stateRef.current.speed);
      } catch {
        // Preferences are a convenience.
      }
      // Default the summary sidebar open on wide screens.
      if (window.innerWidth >= 1180) setSummaryOpen(true);
    });
    return () => {
      window.cancelAnimationFrame(raf);
      playTokenRef.current += 1;
      voiceRef.current?.stop();
      audioEngineRef.current = null;
      voiceRef.current = null;
    };
  }, []);

  const unitStartOf = useCallback((page: number, pageStep: number) => {
    return pageStep === 2 ? page - (page % 2) : page;
  }, []);

  const unitTextOf = useCallback((page: number) => {
    const { pages: currentPages, step: currentStep } = stateRef.current;
    const parts: string[] = [];
    for (let i = page; i < page + currentStep && i < currentPages.length; i++) {
      const paragraphs = currentPages[i]?.paragraphs;
      if (paragraphs?.length) parts.push(paragraphs.join(' '));
    }
    return parts.join(' ');
  }, []);

  // ---------- Page navigation (used by the player, drawers, and TTS loop) ----------
  const advanceRef = useRef<(page: number) => void>(() => {});
  advanceRef.current = (page: number) => {
    const { mode: currentMode, totalPages: total } = stateRef.current;
    const target = Math.max(0, Math.min(page, Math.max(0, total - 1)));
    if (currentMode === '3d') {
      setGotoSignal((prev) => ({ page: target, nonce: (prev?.nonce ?? 0) + 1 }));
    } else {
      setDocCursor(target);
    }
    saveReadingPosition(bookId, target);
  };

  const turnPage = useCallback((dir: 1 | -1) => {
    const { mode: currentMode, step: currentStep } = stateRef.current;
    const current = activeCursorRef.current;
    if (currentMode === '3d') {
      // Manual turns keep the real page-flip animation.
      setSpreadNav((prev) => ({ dir, nonce: (prev?.nonce ?? 0) + 1 }));
    } else {
      advanceRef.current(Math.max(0, current + dir * currentStep));
    }
  }, []);

  // ---------- The playback loop: read page → pre-cache next → auto-turn ----------
  const runPlayback = useCallback(
    async (startPage: number, startOffset: number) => {
      const engine = audioEngineRef.current;
      const client = voiceRef.current;
      if (!engine || !client) return;
      const token = ++playTokenRef.current;
      setPlayError(null);
      setPlayState('loading');
      try {
        let page = Math.max(0, startPage);
        let offset = Math.max(0, startOffset);
        for (;;) {
          const { totalPages: total, step: currentStep, autoAdvance: auto } = stateRef.current;
          if (total < 2 || page >= total) break;
          const unit = unitStartOf(page, currentStep);
          playingPageRef.current = unit;
          setPlayerPage(unit);

          // Pre-cache the next unit's audio in parallel while this one plays.
          const nextUnit = unit + currentStep;
          if (nextUnit < total) engine.prefetchPage(nextUnit, unitTextOf(nextUnit));

          const audio = await engine.synthesizePage(unit, unitTextOf(unit));
          if (token !== playTokenRef.current) return;

          if (audio.audio.length === 0) {
            if (!auto || unit + currentStep >= total) {
              setPlayState('idle');
              return;
            }
            advanceRef.current(unit + currentStep);
            page = unit + currentStep;
            offset = 0;
            continue;
          }

          setPlayState('playing');
          const result = await client.playClip(
            { audio: audio.audio, sampleRate: audio.sampleRate },
            { offsetSamples: offset }
          );
          if (token !== playTokenRef.current) return;
          if (result === 'stopped') return; // paused — the resume point is already captured

          if (!auto || unit + currentStep >= total) {
            setPlayState('idle');
            return;
          }
          // Auto page turn, then continue from the (usually cached) next page.
          advanceRef.current(unit + currentStep);
          page = unit + currentStep;
          offset = 0;
        }
        setPlayState('idle');
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          setPlayError(
            err instanceof Error ? err.message : 'The voice could not read this page.'
          );
        }
        setPlayState('idle');
      }
    },
    [unitStartOf, unitTextOf]
  );

  const handlePlayPause = useCallback(() => {
    const client = voiceRef.current;
    if (!client) return;
    if (playStateRef.current !== 'idle') {
      // Pause: capture the exact sample we stopped at, so the next Play
      // resumes mid-sentence instead of restarting the page.
      const info = client.pausePlayback();
      playTokenRef.current += 1;
      if (info) {
        resumeRef.current = { page: playingPageRef.current, offset: info.offsetSamples };
        setHasResume(true);
      } else {
        resumeRef.current = null;
        setHasResume(false);
      }
      setPlayState('idle');
      return;
    }
    if (summaryVoice !== 'idle') {
      client.stop();
      setSummaryVoice('idle');
    }
    const resume = resumeRef.current;
    if (resume && resume.page >= 0 && resume.page < stateRef.current.totalPages) {
      advanceRef.current(resume.page);
      void runPlayback(resume.page, resume.offset);
      return;
    }
    resumeRef.current = null;
    setHasResume(false);
    const start = unitStartOf(activeCursorRef.current, stateRef.current.step);
    void runPlayback(start, 0);
  }, [runPlayback, unitStartOf, summaryVoice]);

  const handleStop = useCallback(() => {
    playTokenRef.current += 1;
    voiceRef.current?.stop();
    resumeRef.current = null;
    setHasResume(false);
    setPlayState('idle');
    setSummaryVoice('idle');
  }, []);

  const handleSeekPage = useCallback(
    (page: number) => {
      const wasActive = playStateRef.current !== 'idle';
      playTokenRef.current += 1;
      voiceRef.current?.stop();
      resumeRef.current = null;
      setHasResume(false);
      setPlayState('idle');
      const target = Math.max(0, page);
      advanceRef.current(target);
      if (wasActive) {
        const aligned = unitStartOf(target, stateRef.current.step);
        void runPlayback(aligned, 0);
      }
    },
    [runPlayback, unitStartOf]
  );

  const applyVoiceOptions = useCallback((nextVoice: KittenVoice, nextSpeed: number) => {
    setVoice(nextVoice);
    setSpeed(nextSpeed);
    try {
      window.localStorage.setItem(VOICE_PREF_KEY, nextVoice);
      window.localStorage.setItem(SPEED_PREF_KEY, String(nextSpeed));
    } catch {
      // Preferences are a convenience.
    }
    const engine = audioEngineRef.current;
    engine?.setVoiceOptions(nextVoice, nextSpeed);
    if (playStateRef.current === 'idle') return;
    // Restart the current page from the same spot at the new pace.
    const client = voiceRef.current;
    const info = client?.pausePlayback();
    playTokenRef.current += 1;
    const page = playingPageRef.current;
    const offset = info?.offsetSamples ?? 0;
    resumeRef.current = { page, offset };
    setHasResume(true);
    setPlayState('idle');
    void runPlayback(page, offset);
  }, [runPlayback]);

  const handleSpeedChange = useCallback(
    (nextSpeed: number) => applyVoiceOptions(stateRef.current.voice, nextSpeed),
    [applyVoiceOptions]
  );
  const handleVoiceChange = useCallback(
    (nextVoice: KittenVoice) => applyVoiceOptions(nextVoice, stateRef.current.speed),
    [applyVoiceOptions]
  );

  const getProgress = useCallback((): PlaybackProgress | null => {
    const info = voiceRef.current?.playbackInfo();
    if (!info || info.totalSamples === 0) return null;
    return {
      pageRatio: info.samples / info.totalSamples,
      elapsedSeconds: info.samples / info.sampleRate,
      totalSeconds: info.totalSamples / info.sampleRate,
    };
  }, []);

  // ---------- Contents + search ----------
  const chapters = useMemo(() => {
    const list: { title: string; page: number }[] = [];
    for (let i = 0; i < pages.length && list.length < 300; i++) {
      const heading = pages[i]?.chapterHeading;
      if (!heading) continue;
      if (list.length > 0 && list[list.length - 1].title === heading) continue;
      list.push({ title: heading, page: i });
    }
    return list;
  }, [pages]);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{ page: number; snippet: string }[]>([]);
  useEffect(() => {
    const needle = searchQuery.trim().toLowerCase();
    const timer = setTimeout(() => {
      if (needle.length < 2) {
        setSearchResults([]);
        return;
      }
      const results: { page: number; snippet: string }[] = [];
      for (let i = 0; i < pagesRef.current.length && results.length < 200; i++) {
        const text = pagesRef.current[i]?.paragraphs?.join(' ') ?? '';
        const at = text.toLowerCase().indexOf(needle);
        if (at < 0) continue;
        const from = Math.max(0, at - 40);
        results.push({
          page: i,
          snippet: `${from > 0 ? '…' : ''}${text
            .slice(from, at + needle.length + 60)
            .replace(/\s+/g, ' ')
            .trim()}…`,
        });
      }
      setSearchResults(results);
    }, 200);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const jumpToPage = useCallback(
    (page: number) => {
      setOpenDrawer(null);
      const wasActive = playStateRef.current !== 'idle';
      playTokenRef.current += 1;
      voiceRef.current?.stop();
      resumeRef.current = null;
      setHasResume(false);
      setPlayState('idle');
      advanceRef.current(Math.max(0, page));
      if (wasActive) {
        void runPlayback(unitStartOf(Math.max(0, page), stateRef.current.step), 0);
      }
    },
    [runPlayback, unitStartOf]
  );

  // ---------- Predictive proportional summaries ----------
  const summaryEngine = useMemo(
    () => (typeof window === 'undefined' ? null : getBlockSummaryEngine()),
    []
  );
  const blocks = useSyncExternalStore(
    summaryEngine?.subscribe ?? noopSubscribe,
    summaryEngine?.getSnapshot ?? (() => EMPTY_BLOCKS),
    () => EMPTY_BLOCKS
  );
  const summaryError = summaryEngine?.getError() ?? null;
  const summaryDownload = summaryEngine?.getDownload() ?? null;
  const summaryDone = blocks.filter((b) => b.status === 'done' && b.text).length;

  const openedSummaryForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!summaryEngine || !book || pages.length < 2) return;
    if (openedSummaryForRef.current === book.id) return;
    openedSummaryForRef.current = book.id;
    summaryEngine.open(book, pages.length, (i) => ({
      heading: pagesRef.current[i]?.chapterHeading,
      text: pagesRef.current[i]?.paragraphs.join(' ') ?? '',
    }));
  }, [summaryEngine, book, pages]);
  useEffect(
    () => () => {
      summaryEngine?.close();
      openedSummaryForRef.current = null;
    },
    [summaryEngine]
  );
  // Predictive: the section the reader is inside (and the next) are written first.
  useEffect(() => {
    summaryEngine?.prioritize(activeCursor);
  }, [summaryEngine, activeCursor]);

  const handleListenSummaries = useCallback(async () => {
    const client = voiceRef.current;
    if (!client) return;
    if (summaryVoice !== 'idle') {
      client.stop();
      setSummaryVoice('idle');
      return;
    }
    if (playStateRef.current !== 'idle') handleStop();
    const parts = blocks.filter((b) => b.status === 'done' && b.text);
    if (parts.length === 0) return;
    setSummaryVoice('speaking');
    const text = parts.map((b, i) => `Section ${i + 1}. ${b.text}`).join(' ');
    try {
      const handle = client.speakStream(text, { voice, speed });
      await handle.finished;
    } catch {
      // Stopped or aborted.
    }
    setSummaryVoice('idle');
  }, [blocks, handleStop, summaryVoice, voice, speed]);

  // ---------- Boot: shared-link page + saved bookmark ----------
  const realPagesReady = totalPages >= 2;
  useEffect(() => {
    const boot = bootRef.current;
    if (!boot || !realPagesReady) return;
    if (!boot.gotoSent) {
      boot.gotoSent = true;
      if (boot.pageParam > 0) {
        advanceRef.current(boot.pageParam);
      }
    }
  }, [realPagesReady]);

  // Restore the document cursor the first time the PDF view is used.
  useEffect(() => {
    const boot = bootRef.current;
    if (mode !== 'pdf' || !boot || !realPagesReady || boot.docInit) return;
    boot.docInit = true;
    const target =
      boot.pageParam > 0 ? boot.pageParam : loadReadingPosition(bookId);
    setDocCursor(Math.min(Math.max(0, target), totalPages - 1));
  }, [mode, realPagesReady, totalPages, bookId]);

  // Persist the document cursor (3D mode persists its own).
  useEffect(() => {
    if (mode !== 'pdf' || !realPagesReady) return;
    const timer = setTimeout(() => saveReadingPosition(bookId, docCursor), 400);
    return () => clearTimeout(timer);
  }, [mode, docCursor, realPagesReady, bookId]);

  // Keep the shareable URL in sync with mode + page.
  useEffect(() => {
    if (!realPagesReady) return;
    const params = new URLSearchParams();
    params.set('mode', mode);
    if (activeCursor > 0) params.set('page', String(activeCursor + 1));
    try {
      window.history.replaceState(null, '', `/read/${bookId}?${params.toString()}`);
    } catch {
      // Ignore.
    }
  }, [bookId, mode, activeCursor, realPagesReady]);

  useEffect(() => {
    if (book) document.title = `${book.title} — Bibliotheca 3D Reader`;
  }, [book]);

  const handleModeChange = useCallback(
    (next: ViewMode) => {
      if (next === stateRef.current.mode) return;
      setMode(next);
      if (next === 'pdf') {
        setDocCursor(Math.max(0, activeCursorRef.current));
      } else {
        setGotoSignal((prev) => ({
          page: Math.max(0, activeCursorRef.current),
          nonce: (prev?.nonce ?? 0) + 1,
        }));
      }
    },
    []
  );

  const handleShare = useCallback(() => {
    try {
      const url = `${window.location.origin}/read/${bookId}?mode=${mode}&page=${activeCursor + 1}`;
      void navigator.clipboard?.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable.
    }
  }, [bookId, mode, activeCursor]);

  // Keyboard: document mode turns pages itself; 3D mode has its own handler.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return;
      if (e.key === 'Escape') {
        if (openDrawer) setOpenDrawer(null);
        else if (mode === 'pdf') router.push('/');
        return;
      }
      if (stateRef.current.mode !== 'pdf') return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        turnPage(1);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        turnPage(-1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openDrawer, mode, router, turnPage]);

  // OpenBook3D's Escape closes the reader — navigate back to the storefront.
  const close3DReader = useCallback(() => router.push('/'), [router]);

  // ---------- Non-UI outcomes ----------
  if (notFound && !book) {
    return (
      <main className="fixed inset-0 flex flex-col items-center justify-center gap-5 bg-[#131009] px-6 text-center text-neutral-300">
        <Library className="h-10 w-10 text-amber-500" />
        <div>
          <h1 className="font-serif text-2xl text-neutral-100">Volume not in the open library</h1>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-neutral-400">
            The address <code className="font-mono text-amber-300">/read/{bookId}</code> does not
            match a curated or open-source volume. Browse the storefront and open any book from
            there.
          </p>
        </div>
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-full bg-amber-400 px-5 py-2.5 text-sm font-bold text-neutral-950 transition-colors hover:bg-amber-300"
        >
          <ArrowLeft className="h-4 w-4" /> Back to the library
        </Link>
      </main>
    );
  }

  if (!book) {
    return (
      <main className="fixed inset-0 flex flex-col items-center justify-center gap-4 bg-[#131009] text-neutral-300">
        <Loader2 className="h-7 w-7 animate-spin text-amber-500" />
        <p className="font-mono text-xs uppercase tracking-widest text-neutral-500">
          Opening the volume…
        </p>
      </main>
    );
  }

  const displayCursor = playState !== 'idle' ? playerPage : activeCursor;
  const docLeft = docDouble ? docCursor - (docCursor % 2) : docCursor;

  return (
    <div className="fixed inset-0 flex flex-col overflow-hidden bg-[#131009] text-neutral-200">
      {/* Top bar */}
      <header className="z-30 flex h-12 shrink-0 items-center gap-2 border-b border-white/10 bg-black/50 px-3 backdrop-blur-xl">
        <Link
          href="/"
          className="flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-neutral-400 transition-colors hover:bg-white/10 hover:text-amber-300"
          title="Back to the storefront"
        >
          <ArrowLeft className="h-4 w-4" />
          <span className="hidden sm:inline">Library</span>
        </Link>
        <div className="mx-1 hidden h-5 w-px bg-white/10 sm:block" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-serif text-sm text-neutral-100">{book.title}</h1>
          <p className="truncate text-[10px] text-neutral-500">{book.author}</p>
        </div>

        {/* Mode switch */}
        <div className="flex shrink-0 items-center rounded-xl border border-white/10 bg-white/5 p-0.5 text-xs">
          <button
            onClick={() => handleModeChange('3d')}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-medium transition-colors cursor-pointer ${
              mode === '3d' ? 'bg-amber-400 text-neutral-950 shadow' : 'text-neutral-400 hover:text-neutral-200'
            }`}
            title="Interactive 3D volume"
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span className="hidden md:inline">3D Book</span>
          </button>
          <button
            onClick={() => handleModeChange('pdf')}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-medium transition-colors cursor-pointer ${
              mode === 'pdf' ? 'bg-amber-400 text-neutral-950 shadow' : 'text-neutral-400 hover:text-neutral-200'
            }`}
            title="PDF-style pages"
          >
            <FileText className="h-3.5 w-3.5" />
            <span className="hidden md:inline">PDF Pages</span>
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            onClick={() => setSummaryOpen((prev) => !prev)}
            className={`rounded-lg p-2 transition-colors cursor-pointer ${
              summaryOpen
                ? 'bg-amber-400/20 text-amber-300'
                : 'text-neutral-400 hover:bg-white/10 hover:text-neutral-200'
            }`}
            title="Summary sidebar"
            aria-pressed={summaryOpen}
          >
            <Sparkles className="h-4 w-4" />
          </button>
          <button
            onClick={() => setOpenDrawer(openDrawer === 'toc' ? null : 'toc')}
            className={`rounded-lg p-2 transition-colors cursor-pointer ${
              openDrawer === 'toc'
                ? 'bg-amber-400/20 text-amber-300'
                : 'text-neutral-400 hover:bg-white/10 hover:text-neutral-200'
            }`}
            title="Contents"
          >
            <List className="h-4 w-4" />
          </button>
          <button
            onClick={() => setOpenDrawer(openDrawer === 'search' ? null : 'search')}
            className={`rounded-lg p-2 transition-colors cursor-pointer ${
              openDrawer === 'search'
                ? 'bg-amber-400/20 text-amber-300'
                : 'text-neutral-400 hover:bg-white/10 hover:text-neutral-200'
            }`}
            title="Search inside the book"
          >
            <Search className="h-4 w-4" />
          </button>
          <button
            onClick={handleShare}
            className="rounded-lg p-2 text-neutral-400 transition-colors hover:bg-white/10 hover:text-neutral-200 cursor-pointer"
            title="Copy a shareable link to this page"
          >
            {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Link2 className="h-4 w-4" />}
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Reading stage */}
        <main ref={mainRef} className="relative min-w-0 flex-1">
          {mode === '3d' ? (
            <section className="absolute inset-0" aria-label="3D reading stage">
              <Canvas
                dpr={[1, 2]}
                camera={{ fov: 44, position: [0, 0.02, 6] }}
                gl={{ antialias: true, alpha: true }}
              >
                <color attach="background" args={['#131009']} />
                <ReadingStage
                  book={book}
                  singlePage={singlePage3D}
                  spreadNav={spreadNav}
                  gotoPage={gotoSignal}
                  onClose={close3DReader}
                  onSpreadChange={(cursor, total) =>
                    setSpread((prev) =>
                      prev.cursor === cursor && prev.total === total
                        ? prev
                        : { cursor, total }
                    )
                  }
                  onChaptersChange={() => undefined}
                />
              </Canvas>
              <p className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 font-mono text-[10px] text-neutral-600">
                {singlePage3D
                  ? 'tap a page or use ←/→ to turn'
                  : 'tap a page, or ←/→ to turn the leaf'}
              </p>
            </section>
          ) : (
            <section className="absolute inset-0 overflow-y-auto bg-gradient-to-b from-[#17130d] to-[#100d08]" aria-label="Document reading stage">
              <div className="flex min-h-full items-start justify-center gap-5 p-4 sm:p-8">
                {pages[docLeft] && (
                  <DocSheet page={pages[docLeft]} book={book} isLeftPage />
                )}
                {docDouble && pages[docLeft + 1] && (
                  <DocSheet page={pages[docLeft + 1]} book={book} isLeftPage={false} />
                )}
              </div>
              {/* Floating turn buttons */}
              <button
                onClick={() => turnPage(-1)}
                disabled={docLeft <= 0}
                className="fixed left-3 top-1/2 z-20 -translate-y-1/2 rounded-full border border-white/10 bg-black/60 p-2.5 text-neutral-300 backdrop-blur transition-colors hover:bg-black/80 hover:text-amber-300 disabled:opacity-25 cursor-pointer disabled:cursor-not-allowed"
                title="Previous page"
                aria-label="Previous page"
              >
                <ArrowLeft className="h-4 w-4 rotate-90" />
              </button>
              <button
                onClick={() => turnPage(1)}
                disabled={docLeft + (docDouble ? 2 : 1) >= totalPages}
                className="fixed right-3 top-1/2 z-20 -translate-y-1/2 rounded-full border border-white/10 bg-black/60 p-2.5 text-neutral-300 backdrop-blur transition-colors hover:bg-black/80 hover:text-amber-300 disabled:opacity-25 cursor-pointer disabled:cursor-not-allowed"
                title="Next page"
                aria-label="Next page"
              >
                <ArrowLeft className="h-4 w-4 -rotate-90" />
              </button>
            </section>
          )}

          {realPending && (
            <div className="pointer-events-none absolute bottom-8 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border border-white/10 bg-black/60 px-3.5 py-1.5 font-mono text-[10px] text-neutral-300 backdrop-blur">
              <Loader2 className="h-3 w-3 animate-spin text-amber-400" />
              Fetching the unabridged text…
            </div>
          )}
          {playError && (
            <div className="absolute bottom-8 left-1/2 z-20 -translate-x-1/2 rounded-full border border-red-500/30 bg-red-500/15 px-3.5 py-1.5 text-[11px] text-red-200 backdrop-blur">
              {playError}
            </div>
          )}

          {/* Contents drawer */}
          {openDrawer === 'toc' && (
            <div className="absolute inset-y-0 left-0 z-30 flex w-72 flex-col border-r border-white/10 bg-[#181512]/95 backdrop-blur anim-sidebar-in">
              <header className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3">
                <h4 className="font-serif text-sm text-neutral-100">Contents</h4>
                <button
                  onClick={() => setOpenDrawer(null)}
                  className="rounded-lg p-1.5 text-neutral-500 hover:bg-white/10 hover:text-neutral-200 cursor-pointer"
                  aria-label="Close contents"
                >
                  <X className="h-4 w-4" />
                </button>
              </header>
              <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
                {chapters.length === 0 ? (
                  <p className="px-2 py-3 text-xs leading-relaxed text-neutral-500">
                    Chapter headings appear once the full text has loaded.
                  </p>
                ) : (
                  chapters.map((chapter) => (
                    <button
                      key={`${chapter.page}-${chapter.title}`}
                      onClick={() => jumpToPage(chapter.page)}
                      className={`flex w-full items-baseline justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer ${
                        activeCursor >= chapter.page
                          ? 'text-amber-300'
                          : 'text-neutral-300 hover:bg-white/5'
                      }`}
                    >
                      <span className="truncate font-serif text-xs">{chapter.title}</span>
                      <span className="shrink-0 font-mono text-[10px] text-neutral-500">
                        p. {chapter.page + 1}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Search drawer */}
          {openDrawer === 'search' && (
            <div className="absolute inset-y-0 left-0 z-30 flex w-80 flex-col border-r border-white/10 bg-[#181512]/95 backdrop-blur anim-sidebar-in">
              <header className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3">
                <h4 className="font-serif text-sm text-neutral-100">Search inside</h4>
                <button
                  onClick={() => setOpenDrawer(null)}
                  className="rounded-lg p-1.5 text-neutral-500 hover:bg-white/10 hover:text-neutral-200 cursor-pointer"
                  aria-label="Close search"
                >
                  <X className="h-4 w-4" />
                </button>
              </header>
              <div className="shrink-0 px-3 py-2.5">
                <input
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Find a phrase, name, or place…"
                  aria-label="Search inside the book"
                  className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-neutral-100 placeholder-neutral-500 focus:border-amber-400/50 focus:outline-none focus:ring-1 focus:ring-amber-400/30"
                />
                <p className="mt-1.5 font-mono text-[10px] text-neutral-500">
                  {searchQuery.trim().length >= 2
                    ? `${searchResults.length} ${searchResults.length === 1 ? 'match' : 'matches'}`
                    : 'Type at least two letters'}
                </p>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
                {searchResults.map((result) => (
                  <button
                    key={`${result.page}-${result.snippet.slice(0, 24)}`}
                    onClick={() => jumpToPage(result.page)}
                    className="w-full rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2.5 text-left transition-colors hover:bg-white/[0.08] cursor-pointer"
                  >
                    <span className="font-mono text-[10px] text-amber-400">
                      Page {result.page + 1}
                    </span>
                    <p className="mt-1 line-clamp-2 font-serif text-xs leading-relaxed text-neutral-300">
                      {result.snippet}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </main>

        {/* Summary sidebar — a sibling column, never an overlay on the book */}
        {summaryOpen && (
          <div className="max-md:fixed max-md:inset-y-0 max-md:right-0 max-md:z-40 max-md:w-[min(92vw,360px)] max-md:shadow-2xl md:static md:flex md:w-[340px] md:shrink-0">
            <SummarySidebar
              book={book}
              blocks={blocks}
              error={summaryError}
              download={summaryDownload}
              progress={{ done: summaryDone, total: blocks.length }}
              cursor={activeCursor}
              voiceState={summaryVoice}
              onListenSummaries={() => void handleListenSummaries()}
              onRegenerate={() => summaryEngine?.regenerate()}
              onJumpToPage={jumpToPage}
              onClose={() => setSummaryOpen(false)}
            />
          </div>
        )}
      </div>

      <PlayerBar
        state={playState}
        cursor={displayCursor}
        totalPages={totalPages}
        autoAdvance={autoAdvance}
        speed={speed}
        voice={voice}
        hasResume={hasResume}
        getProgress={getProgress}
        onPlayPause={handlePlayPause}
        onStop={handleStop}
        onPrevPage={() => turnPage(-1)}
        onNextPage={() => turnPage(1)}
        onSeekPage={handleSeekPage}
        onSpeedChange={handleSpeedChange}
        onVoiceChange={handleVoiceChange}
        onToggleAutoAdvance={() => setAutoAdvance((prev) => !prev)}
      />
    </div>
  );
}
