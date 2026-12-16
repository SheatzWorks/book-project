type Pending = { resolve: (s: Float32Array) => void; reject: (e: Error) => void };

/**
 * Session-long TTS front-end.
 *
 * Synthesis runs across a small pool of workers so several pages can be
 * generated at once — the rolling lookahead window fills much faster than a
 * single worker could manage. Every result is cached for the whole session,
 * so a page that was heard (or pre-generated) once is instant thereafter.
 */
const WORKER_COUNT = Math.min(
  4,
  typeof navigator !== 'undefined' && navigator.hardwareConcurrency
    ? Math.max(1, Math.floor(navigator.hardwareConcurrency / 2))
    : 2
);

interface WorkerSlot {
  worker: Worker;
  busy: boolean;
}

class PageAudio {
  private slots: WorkerSlot[] = [];
  private queue: Array<() => void> = [];
  private seq = 0;
  private pending = new Map<number, Pending>();
  private cache = new Map<string, Float32Array>();
  private ctx: AudioContext | null = null;
  private source: AudioBufferSourceNode | null = null;
  private session = 0;
  onEnded: (() => void) | null = null;

  private ensureSlots() {
    if (this.slots.length > 0) return;
    for (let i = 0; i < WORKER_COUNT; i++) {
      const worker = new Worker(new URL('./tts.worker.ts', import.meta.url), { type: 'module' });
      const slot: WorkerSlot = { worker, busy: false };
      worker.onmessage = (e) => {
        const { id, ok, samples, error } = e.data as { id: number; ok: boolean; samples: Float32Array; error: string };
        slot.busy = false;
        this.runQueue();
        const p = this.pending.get(id);
        this.pending.delete(id);
        if (!p) return;
        if (ok) p.resolve(samples);
        else p.reject(new Error(error));
      };
      this.slots.push(slot);
    }
  }

  private runQueue() {
    while (this.queue.length > 0) {
      const slot = this.slots.find((s) => !s.busy);
      if (!slot) return;
      const next = this.queue.shift();
      if (next) next();
    }
  }

  /** Run `task` on a free worker, waiting for one if the pool is saturated. */
  private schedule(task: (worker: Worker) => void): void {
    const slot = this.slots.find((s) => !s.busy);
    if (slot) {
      slot.busy = true;
      task(slot.worker);
      return;
    }
    this.queue.push(() => {
      const free = this.slots.find((s) => !s.busy);
      if (!free) return;
      free.busy = true;
      task(free.worker);
    });
  }

  async prepare(text: string, voice: string, speed: number): Promise<Float32Array> {
    const key = `${voice}|${speed}|${text}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    this.ensureSlots();
    const id = ++this.seq;
    const samples = await new Promise<Float32Array>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.schedule((worker) => {
        worker.postMessage({ id, text, voice, speed } as { id: number; text: string; voice: string; speed: number });
      });
    });
    // Keep the whole session's audio cached: a page heard once is instant
    // thereafter. Entries are a few hundred KB each, and the reader only ever
    // synthesizes the pages it visits.
    this.cache.set(key, samples);
    return samples;
  }

  private context() {
    if (!this.ctx) this.ctx = new AudioContext();
    return this.ctx;
  }

  async play(samples: Float32Array) {
    const ctx = this.context();
    if (ctx.state === 'suspended') await ctx.resume();
    this.stopSource();
    const buf = ctx.createBuffer(1, samples.length, 24000);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      ch[i] = samples[i];
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    const sess = this.session;
    src.onended = () => {
      if (sess === this.session) this.onEnded?.();
    };
    this.source = src;
    src.start();
  }

  private stopSource() {
    if (this.source) {
      this.source.onended = null;
      try {
        this.source.stop();
      } catch {}
      this.source = null;
    }
  }

  stop() {
    this.session++;
    this.stopSource();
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
    this.ctx?.close();
    this.ctx = null;
    this.cache.clear();
  }
}

export const pageAudio = new PageAudio();