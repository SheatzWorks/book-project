type Pending = { resolve: (s: Float32Array) => void; reject: (e: Error) => void };

class PageAudio {
  private worker: Worker | null = null;
  private seq = 0;
  private pending = new Map<number, Pending>();
  private cache = new Map<string, Float32Array>();
  private ctx: AudioContext | null = null;
  private src: AudioBufferSourceNode | null = null;
  private session = 0;
  onEnded: (() => void) | null = null;
  private ensureWorker() {
    if (!this.worker) {
      this.worker = new Worker(new URL('./tts.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e) => {
        const { id, ok, samples, error } = e.data as { id: number; ok: boolean; samples: Float32Array; error: string };
        const p = this.pending.get(id);
        this.pending.delete(id);
        if (!p) return;
        ok ? p.resolve(samples) : p.reject(new Error(error));
      };
    }
    return this.worker;
  }

  /** Synthesize (or return cached) PCM for a page without playing it. */
  async prepare(text: string, voice: string, speed: number): Promise<Float32Array> {
    const key = `${voice}|${speed}|${text}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const w = this.ensureWorker();
    const id = ++this.seq;
    const samples = await new Promise<Float32Array>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      w.postMessage({ id, text, voice, speed } as { id: number; text: string; voice: string; speed: number });
    });
    if (this.cache.size > 12) this.cache.delete(this.cache.keys().next().value as string);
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
    if (samples.buffer) {
      buf.copyFromChannel(samples as Float32Array, 0, 0);
    } else {
      // Manual copy if needed
      const ch = buf.getChannelData(0);
      for (let i = 0; i < samples.length; i++) {
        ch[i] = samples[i];
      }
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    const sess = this.session;
    src.onended = () => {
      if (sess === this.session) this.onEnded?.();
    };
    this.src = src;
    src.start();
  }

  private stopSource() {
    if (this.src) {
      this.src.onended = null;
      try {
        this.src!.stop();
      } catch {}
      this.src = null;
    }
  }

  stop() {
    this.session++;
    this.stopSource();
  }

  dispose() {
    this.stop();
    this.worker?.terminate();
    this.worker = null;
    this.ctx?.close();
    this.ctx = null;
    this.cache.clear();
  }
}

export const pageAudio = new PageAudio();
