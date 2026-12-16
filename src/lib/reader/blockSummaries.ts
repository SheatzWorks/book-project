'use client';

/**
 * Predictive, proportional block summaries.
 *
 * A volume is split into page blocks whose size GROWS WITH THE BOOK: a short
 * story is covered by a handful of blocks, a 300-print-page novel by ~20 —
 * so the total summary length stays proportional to the book's length
 * instead of always collapsing into the same 15-20 lines.
 *
 * Blocks are generated ONE AT A TIME on-device (T5 via wllama), starting with
 * the block the reader is currently inside and the next one, then the rest in
 * the background. Completed blocks persist in localStorage and are restored
 * verbatim on reopen — the sidebar keeps growing instead of resetting, and
 * generation resumes from the first missing block.
 */

import type { BookItem } from '@/types/book';
import { summarizeBook } from '@/lib/ai/summarizerClient';

export interface BlockSummary {
  index: number;
  /** 0-based inclusive. */
  startPage: number;
  /** 0-based exclusive. */
  endPage: number;
  heading?: string;
  text: string;
  status: 'queued' | 'writing' | 'done' | 'error';
}

/** What the reader knows about one page (heading + plain text). */
export interface PageProbe {
  heading?: string;
  text: string;
}

const STORAGE_KEY = 'bibliotheca:block-summaries:v1';
const MAX_STORED_BOOKS = 60;
/** Target number of blocks for a full-length volume. */
const TARGET_BLOCKS = 20;
/** A block never holds fewer/more pages than this. */
const MIN_BLOCK_PAGES = 5;
const MAX_BLOCK_PAGES = 90;
/** Pages of a block sampled for its summary (keeps one block ≈ 4 passages). */
const PAGES_SAMPLED_PER_BLOCK = 4;
const PAGE_SAMPLE_CHARS = 1100;

interface StoredBlock {
  startPage: number;
  endPage: number;
  heading?: string;
  text: string;
}

interface StoredSummaries {
  version: 1;
  pagesTotal: number;
  blocks: StoredBlock[];
}

export function planBlocks(totalPages: number): { startPage: number; endPage: number }[] {
  const pages = Math.max(1, Math.floor(totalPages));
  const blockPages = Math.min(
    MAX_BLOCK_PAGES,
    Math.max(MIN_BLOCK_PAGES, Math.ceil(pages / TARGET_BLOCKS))
  );
  const blocks: { startPage: number; endPage: number }[] = [];
  for (let start = 0; start < pages; start += blockPages) {
    blocks.push({ startPage: start, endPage: Math.min(pages, start + blockPages) });
  }
  return blocks;
}

type Listener = () => void;

export class BlockSummaryEngine {
  private bookId: string | null = null;
  private title = '';
  private author = '';
  private blocks: BlockSummary[] = [];
  private snapshot: BlockSummary[] = [];
  private pageAt: ((page: number) => PageProbe) | null = null;
  private totalPages = 0;
  private listeners = new Set<Listener>();
  private controller: AbortController | null = null;
  private running = false;
  private preferredIndex: number | null = null;
  private error: string | null = null;
  private download: { loaded: number; total: number } | null = null;

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  /** Stable reference between emits — required by useSyncExternalStore. */
  getSnapshot = (): BlockSummary[] => this.snapshot;
  getError = (): string | null => this.error;
  getDownload = (): { loaded: number; total: number } | null => this.download;

  private emit(): void {
    this.snapshot = this.blocks.map((block) => ({ ...block }));
    for (const fn of this.listeners) fn();
  }

  /**
   * Plans (and restores) the blocks for a volume. Call once per book once its
   * REAL paginated text exists — never for the one-page loading placeholder.
   */
  open(book: BookItem, totalPages: number, pageAt: (page: number) => PageProbe): void {
    this.controller?.abort();
    this.controller = null;
    this.running = false;
    this.preferredIndex = null;
    this.error = null;
    this.download = null;
    this.bookId = book.id;
    this.title = book.title;
    this.author = book.author;
    this.pageAt = pageAt;
    this.totalPages = Math.max(1, totalPages);
    this.blocks = planBlocks(this.totalPages).map((range, index) => {
      const probe = pageAt(range.startPage);
      return {
        index,
        startPage: range.startPage,
        endPage: range.endPage,
        heading: probe.heading,
        text: '',
        status: 'queued' as const,
      };
    });
    this.restore();
    this.emit();
    void this.pump();
  }

  /** Stops generation and drops the current book (reader unmounted). */
  close(): void {
    this.controller?.abort();
    this.controller = null;
    this.running = false;
    this.bookId = null;
    this.pageAt = null;
    this.blocks = [];
    this.snapshot = [];
    this.error = null;
    this.download = null;
  }

  /**
   * Predictive priority: the block containing this page is generated next,
   * then the engine continues with the remaining queued blocks. Already-done
   * blocks are never regenerated.
   */
  prioritize(page: number): void {
    if (!this.bookId) return;
    const block = this.blocks.find(
      (b) => page >= b.startPage && page < b.endPage
    );
    if (!block || block.status !== 'queued') return;
    this.preferredIndex = block.index;
    void this.pump();
  }

  /** Manual reset: forget everything (including storage) and start over. */
  regenerate(): void {
    if (!this.bookId) return;
    this.forget(this.bookId);
    for (const block of this.blocks) {
      block.text = '';
      block.status = 'queued';
    }
    this.error = null;
    this.preferredIndex = 0;
    this.emit();
    void this.pump();
  }

  /** Total blocks / finished blocks, for the sidebar header. */
  progress(): { done: number; total: number } {
    return {
      done: this.blocks.filter((b) => b.status === 'done' && b.text).length,
      total: this.blocks.length,
    };
  }

  private async pump(): Promise<void> {
    if (this.running || !this.bookId || !this.pageAt) return;
    this.running = true;
    try {
      for (;;) {
        const next = this.pickNext();
        if (!next) break;
        const controller = new AbortController();
        this.controller = controller;
        next.status = 'writing';
        this.emit();
        try {
          const text = await summarizeBook(
            { title: this.title, author: this.author, excerpt: this.excerptFor(next) },
            (progress) => {
              if (progress.stage === 'download') {
                this.download = { loaded: progress.loaded, total: progress.total };
                this.emit();
              }
            },
            controller.signal
          );
          this.download = null;
          if (text) {
            next.text = text;
            next.status = 'done';
            this.persist();
          } else {
            next.status = 'error';
            this.error = 'The model returned an empty summary for this section.';
          }
          this.emit();
        } catch (err) {
          this.download = null;
          if ((err as Error)?.name === 'AbortError') {
            next.status = 'queued';
            this.emit();
            return;
          }
          next.status = 'error';
          this.error =
            err instanceof Error ? err.message : 'The summary engine could not run.';
          this.emit();
        }
      }
    } finally {
      this.running = false;
      this.controller = null;
    }
  }

  private pickNext(): BlockSummary | null {
    if (this.preferredIndex !== null) {
      const preferred = this.blocks[this.preferredIndex];
      this.preferredIndex = null;
      if (preferred && preferred.status === 'queued') return preferred;
    }
    return this.blocks.find((b) => b.status === 'queued') ?? null;
  }

  /**
   * Builds the model input for one block: up to four evenly spaced pages,
   * each trimmed, so a 90-page block still costs only ~4 model passages.
   */
  private excerptFor(block: BlockSummary): string {
    const span = block.endPage - block.startPage;
    const samples = Math.min(PAGES_SAMPLED_PER_BLOCK, span);
    const parts: string[] = [];
    for (let i = 0; i < samples; i++) {
      const offset =
        samples === 1 ? 0 : Math.round((i * (span - 1)) / (samples - 1));
      const probe = this.pageAt?.(block.startPage + offset);
      const raw = (probe?.text ?? '').replace(/\s+/g, ' ').trim();
      if (raw) parts.push(raw.slice(0, PAGE_SAMPLE_CHARS));
    }
    return parts.join('\n\n');
  }

  private restore(): void {
    if (!this.bookId) return;
    try {
      const raw = window.localStorage?.getItem(STORAGE_KEY);
      if (!raw) return;
      const map = JSON.parse(raw) as Record<string, StoredSummaries>;
      const saved = map[this.bookId];
      if (!saved || saved.version !== 1 || saved.pagesTotal !== this.totalPages) return;
      for (const stored of saved.blocks) {
        const target = this.blocks.find(
          (b) => b.startPage === stored.startPage && b.endPage === stored.endPage
        );
        if (target && target.status === 'queued' && stored.text) {
          target.text = stored.text;
          target.status = 'done';
        }
      }
    } catch {
      // Corrupt or unavailable storage — generation simply starts fresh.
    }
  }

  private persist(): void {
    if (!this.bookId) return;
    try {
      const raw = window.localStorage?.getItem(STORAGE_KEY);
      const map: Record<string, StoredSummaries> = raw ? JSON.parse(raw) : {};
      const done = this.blocks
        .filter((b) => b.status === 'done' && b.text)
        .map((b) => ({ startPage: b.startPage, endPage: b.endPage, heading: b.heading, text: b.text }));
      if (done.length === 0) return;
      map[this.bookId] = { version: 1, pagesTotal: this.totalPages, blocks: done };
      const ids = Object.keys(map);
      if (ids.length > MAX_STORED_BOOKS) {
        for (const stale of ids.slice(0, ids.length - MAX_STORED_BOOKS)) delete map[stale];
      }
      window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(map));
    } catch {
      // Quota or private mode — the session keeps its in-memory copy.
    }
  }

  private forget(bookId: string): void {
    try {
      const raw = window.localStorage?.getItem(STORAGE_KEY);
      if (!raw) return;
      const map = JSON.parse(raw) as Record<string, StoredSummaries>;
      delete map[bookId];
      window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(map));
    } catch {
      // Ignore.
    }
  }
}

let sharedEngine: BlockSummaryEngine | null = null;

/** One reader is open at a time, so one shared engine suffices. */
export function getBlockSummaryEngine(): BlockSummaryEngine {
  if (!sharedEngine) sharedEngine = new BlockSummaryEngine();
  return sharedEngine;
}
