import { CHUNK_CHARS, FIRST_CHUNK_CHARS, splitForSpeech } from '@/lib/ai/speechChunks';

export interface StreamSpeaker {
  /** Queue a newly completed sentence for immediate synthesis + playback. */
  push: (text: string) => void;
  /** Signal that no more sentences will arrive; `done` resolves after playback drains. */
  finish: () => void;
  /** Resolves when all queued audio completes or is cancelled; rejects on non-cancelled error. */
  done: Promise<void>;
}

type Priority = 'high' | 'low';

type Pending = {
  resolve: (s: Float32Array) => void;
  reject: (e: Error) => void;
  worker?: Worker;
};

type QueuedTask = {
  priority: Priority;
  start: (worker: Worker) => void;
  reject: (e: Error) => void;
};

interface WorkerSlot {
  worker: Worker;
  busy: boolean;
}

/**
 * Single warmed TTS worker with sentence-first progressive playback.
 *
 * Why 1 worker instead of 2–4:
 * - Each worker loads its own ~24 MB ONNX runtime + model + tokenizer; multiple
 *   workers double cold-start download/parse time and compete for CPU cores.
 * - Splitting the active page into sentence chunks (~240 chars) and running the
 *   first chunk at `high` priority cuts time-to-first-audio by 4–6× while the
 *   remaining chunks synthesize seamlessly behind it during playback.
 */
const WORKER_COUNT = 1;

class PageAudio {
  private slots: WorkerSlot[] = [];
  private queue: QueuedTask[] = [];
  private seq = 0;
  private pending = new Map<number, Pending>();
  private cache = new Map<string, Float32Array>();
  private ctx: AudioContext | null = null;
  private source: AudioBufferSourceNode | null = null;
  private resolveSource: ((completed: boolean) => void) | null = null;
  private targetSpeed = 1;
  private currentSynthesizedSpeed = 1;
  private session = 0;
  private warmed = false;
  onEnded: (() => void) | null = null;

  private failSlot(slot: WorkerSlot, reason: string) {
    slot.busy = false;
    slot.worker.terminate();
    this.slots = this.slots.filter((s) => s !== slot);
    this.warmed = false;
    const err = new Error(reason);
    for (const [id, p] of this.pending.entries()) {
      if (p.worker === slot.worker) {
        this.pending.delete(id);
        p.reject(err);
      }
    }
    if (this.slots.length === 0) {
      const queued = this.queue.splice(0);
      for (const task of queued) task.reject(err);
    } else {
      this.runQueue();
    }
  }

  private ensureSlots() {
    if (this.slots.length > 0) return;
    for (let i = 0; i < WORKER_COUNT; i++) {
      const worker = new Worker(new URL('./tts.worker.ts', import.meta.url), { type: 'module' });
      const slot: WorkerSlot = { worker, busy: false };
      worker.onmessage = (e) => {
        const { id, ok, samples, error } = e.data as {
          id: number;
          ok: boolean;
          samples: Float32Array;
          error: string;
        };
        slot.busy = false;
        this.runQueue();
        const p = this.pending.get(id);
        this.pending.delete(id);
        if (!p) return;
        if (ok) p.resolve(samples);
        else p.reject(new Error(error));
      };
      worker.onerror = () => this.failSlot(slot, 'The TTS worker stopped unexpectedly.');
      worker.onmessageerror = () => this.failSlot(slot, 'The TTS worker returned unreadable data.');
      this.slots.push(slot);
    }
  }

  private runQueue() {
    while (this.queue.length > 0) {
      const slot = this.slots.find((s) => !s.busy);
      if (!slot) return;
      const next = this.queue.shift();
      if (!next) return;
      slot.busy = true;
      next.start(slot.worker);
    }
  }

  private schedule(task: QueuedTask): void {
    const slot = this.slots.find((s) => !s.busy);
    if (slot) {
      slot.busy = true;
      task.start(slot.worker);
      return;
    }
    if (task.priority === 'high') {
      // Keep active-page chunks ahead of background prefetches while preserving
      // their own sentence order (c0, c1, c2...).
      let insertAt = 0;
      while (insertAt < this.queue.length && this.queue[insertAt].priority === 'high') {
        insertAt++;
      }
      this.queue.splice(insertAt, 0, task);
    } else {
      this.queue.push(task);
    }
  }

  /** Pre-loads the ONNX model in the worker so the first Play starts faster. */
  warm(): void {
    if (this.warmed || typeof Worker === 'undefined') return;
    this.warmed = true;
    this.ensureSlots();
    const id = ++this.seq;
    const entry: Pending = {
      resolve: () => undefined,
      reject: () => {
        this.warmed = false;
      },
    };
    this.pending.set(id, entry);
    this.schedule({
      priority: 'low',
      start: (worker) => {
        entry.worker = worker;
        worker.postMessage({ type: 'warm', id });
      },
      reject: () => {
        this.pending.delete(id);
        this.warmed = false;
      },
    });
  }

  /** Drop queued low-priority prefetch tasks so a new active page goes next. */
  clearPrefetch(): void {
    const kept: QueuedTask[] = [];
    const dropped: QueuedTask[] = [];
    for (const task of this.queue) {
      if (task.priority === 'low') dropped.push(task);
      else kept.push(task);
    }
    this.queue = kept;
    for (const task of dropped) task.reject(new Error('Prefetch cancelled.'));
  }

  /** Drop all queued (not-yet-started) synthesis tasks on stop/page switch. */
  clearQueue(): void {
    const dropped = this.queue.splice(0);
    for (const task of dropped) task.reject(new Error('Speech cancelled.'));
  }

  async prepare(
    text: string,
    voice: string,
    speed: number,
    priority: Priority = 'low'
  ): Promise<Float32Array> {
    const key = `${voice}|${speed}|${text}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    this.ensureSlots();
    const id = ++this.seq;
    const samples = await new Promise<Float32Array>((resolve, reject) => {
      const entry: Pending = { resolve, reject };
      this.pending.set(id, entry);
      this.schedule({
        priority,
        start: (worker) => {
          entry.worker = worker;
          worker.postMessage({ type: 'speak', id, text, voice, speed });
        },
        reject: (err) => {
          this.pending.delete(id);
          reject(err);
        },
      });
    });
    this.cache.set(key, samples);
    return samples;
  }

  private context() {
    if (!this.ctx) this.ctx = new AudioContext();
    return this.ctx;
  }

  /** Adjust playback rate immediately for the currently playing audio. */
  setPlaybackSpeed(speed: number) {
    const clamped = Math.min(2, Math.max(0.5, speed));
    this.targetSpeed = clamped;
    if (this.source && this.source.playbackRate) {
      this.source.playbackRate.value = Math.min(
        2,
        Math.max(0.5, clamped / this.currentSynthesizedSpeed)
      );
    }
  }

  private async playBuffer(
    samples: Float32Array,
    sess: number,
    synthesizedSpeed = 1
  ): Promise<boolean> {
    const ctx = this.context();
    if (ctx.state === 'suspended') await ctx.resume();
    if (sess !== this.session) return false;
    this.stopSource();
    const buf = ctx.createBuffer(1, samples.length, 24000);
    // Ensure a plain ArrayBuffer-backed view for copyToChannel (native memcpy).
    const copy = new Float32Array(samples.length);
    copy.set(samples);
    buf.copyToChannel(copy, 0);
    return new Promise<boolean>((resolve) => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      this.currentSynthesizedSpeed = Math.min(2, Math.max(0.5, synthesizedSpeed));
      if (src.playbackRate) {
        src.playbackRate.value = Math.min(
          2,
          Math.max(0.5, this.targetSpeed / this.currentSynthesizedSpeed)
        );
      }
      src.connect(ctx.destination);
      this.resolveSource = resolve;
      src.onended = () => {
        if (this.source === src) this.source = null;
        if (this.resolveSource === resolve) this.resolveSource = null;
        resolve(sess === this.session);
      };
      this.source = src;
      src.start();
    });
  }

  async play(samples: Float32Array) {
    const sess = this.session;
    const completed = await this.playBuffer(samples, sess);
    if (completed && sess === this.session) this.onEnded?.();
  }

  /**
   * Real-time sentence-streaming playback: callers push sentences as they
   * arrive from SSE; the first short chunk (~120 chars) synthesizes at high
   * priority and starts playing while subsequent sentences stream and queue
   * behind it. Fires `onEnded` once after `finish()` and the final chunk ends.
   */
  beginStream(
    voice: string,
    speed: number,
    options?: {
      isCancelled?: () => boolean;
      onFirstChunkReady?: () => void;
    }
  ): StreamSpeaker {
    const sess = this.session;
    const cancelled = () => sess !== this.session || Boolean(options?.isCancelled?.());

    const pendingChunks: Promise<Float32Array>[] = [];
    let ended = false;
    let pushedAny = false;
    let playedAny = false;
    let draining = false;
    let notify: (() => void) | null = null;
    let resolveDone!: () => void;
    let rejectDone!: (err: unknown) => void;
    let settled = false;

    const finishDone = (err?: unknown) => {
      if (settled) return;
      settled = true;
      if (err !== undefined) rejectDone(err);
      else resolveDone();
    };

    const done = new Promise<void>((resolve, reject) => {
      resolveDone = resolve;
      rejectDone = reject;
    });

    const waitForNext = () =>
      new Promise<void>((resolve) => {
        notify = () => {
          notify = null;
          resolve();
        };
      });

    const drain = async () => {
      if (draining) return;
      draining = true;
      try {
        while (true) {
          if (cancelled()) {
            finishDone();
            return;
          }
          if (pendingChunks.length === 0) {
            if (ended) {
              if (playedAny && !cancelled()) this.onEnded?.();
              finishDone();
              return;
            }
            await waitForNext();
            continue;
          }
          const nextPromise = pendingChunks.shift()!;
          let samples: Float32Array;
          try {
            samples = await nextPromise;
          } catch (err) {
            if (cancelled()) {
              finishDone();
              return;
            }
            finishDone(err);
            return;
          }
          if (cancelled()) {
            finishDone();
            return;
          }
          if (samples.length === 0) continue;

          if (!playedAny) {
            playedAny = true;
            options?.onFirstChunkReady?.();
          }
          const completed = await this.playBuffer(samples, sess, speed);
          if (!completed || cancelled()) {
            finishDone();
            return;
          }
        }
      } finally {
        draining = false;
      }
    };

    return {
      push: (text: string) => {
        if (ended || cancelled()) return;
        const pieces = splitForSpeech(text, CHUNK_CHARS, {
          firstChunkChars: pushedAny ? CHUNK_CHARS : FIRST_CHUNK_CHARS,
        });
        if (pieces.length === 0) return;
        pushedAny = true;
        for (const piece of pieces) {
          const p = this.prepare(piece, voice, speed, 'high');
          // Prevent UnhandledPromiseRejection if stop()/clearQueue() cancels later chunks.
          p.catch(() => undefined);
          pendingChunks.push(p);
        }
        notify?.();
        void drain();
      },
      finish: () => {
        if (ended) return;
        ended = true;
        notify?.();
        void drain();
      },
      done,
    };
  }

  /**
   * Progressive sentence-first playback for already-available text.
   */
  async playText(
    text: string,
    voice: string,
    speed: number,
    options?: {
      isCancelled?: () => boolean;
      onFirstChunkReady?: () => void;
    }
  ): Promise<void> {
    const stream = this.beginStream(voice, speed, options);
    stream.push(text);
    stream.finish();
    return stream.done;
  }

  private stopSource() {
    if (this.source) {
      this.source.onended = null;
      try {
        this.source.stop();
      } catch {}
      this.source = null;
    }
    const resolve = this.resolveSource;
    this.resolveSource = null;
    resolve?.(false);
  }

  stop() {
    this.session++;
    this.stopSource();
    this.clearQueue();
  }

  /** Install (or clear) the callback fired when playback finishes naturally. */
  setOnEnded(fn: (() => void) | null) {
    this.onEnded = fn;
  }

  dispose() {
    this.stop();
    for (const slot of this.slots) slot.worker.terminate();
    this.slots = [];
    this.queue = [];
    this.pending.clear();
    this.warmed = false;
    this.ctx?.close();
    this.ctx = null;
    this.cache.clear();
  }
}

export const pageAudio = new PageAudio();
