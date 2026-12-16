/**
 * Main-thread voice client for Kitten TTS.
 *
 * Synthesis happens in a module worker (`kitten.worker.ts`) so the reader
 * never stalls. If a module worker cannot start — some dev-server policies
 * refuse them — the client transparently synthesizes on the main thread with
 * a lazily imported copy of the model, which still works, just less smoothly.
 *
 * Playback goes through a single AudioContext so `stop()` can always cancel
 * whatever is currently speaking.
 */
import {
  KITTEN_SAMPLE_RATE,
  type KittenVoice,
  type SpeakOptions,
  type SpokenClip,
  type VoiceProgress,
} from './kittenVoices';

interface PendingSynthesis {
  resolve: (clip: SpokenClip) => void;
  reject: (error: Error) => void;
  onProgress?: (progress: VoiceProgress) => void;
}

interface WorkerReply {
  id?: number;
  type?: string;
  stage?: VoiceProgress['stage'];
  loaded?: number;
  total?: number;
  ready?: boolean;
  audio?: Float32Array;
  sampleRate?: number;
  error?: string;
}

export interface SpeechHandle {
  /** Resolves when playback ends, or when `stop()` is called. */
  finished: Promise<void>;
  /** Cancels synthesis (if still running) and playback. */
  stop: () => void;
}

type AudioContextConstructor = typeof AudioContext;

function abortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('Speech stopped.', 'AbortError');
  }
  const error = new Error('Speech stopped.');
  error.name = 'AbortError';
  return error;
}

class KittenVoiceClient {
  private worker: Worker | null = null;
  private workerDisabled = false;
  private pending = new Map<number, PendingSynthesis>();
  private nextId = 1;
  private session = 0;

  private localEngine: Promise<import('./kittenTts').KittenTts> | null = null;
  private context: AudioContext | null = null;
  private source: AudioBufferSourceNode | null = null;
  private endPlayback: (() => void) | null = null;
  // Position tracking for the reader's player bar / pause-and-resume.
  private playingClip: SpokenClip | null = null;
  private playingOffset = 0;
  private playingStartedAt = 0;

  /** True while audio is actually playing. */
  get playing(): boolean {
    return this.source !== null;
  }

  private spawnWorker(): Worker | null {
    if (this.worker) return this.worker;
    if (this.workerDisabled) return null;
    if (typeof Worker === 'undefined') {
      this.workerDisabled = true;
      return null;
    }

    let worker: Worker;
    try {
      worker = new Worker(new URL('./kitten.worker.ts', import.meta.url), {
        type: 'module',
        name: 'bibliotheca-kitten',
      });
    } catch {
      this.workerDisabled = true;
      return null;
    }

    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      const data = event.data;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'progress' && data.stage) {
        const progress: VoiceProgress = {
          stage: data.stage,
          loaded: Number(data.loaded) || 0,
          total: Number(data.total) || 0,
        };
        for (const pending of this.pending.values()) pending.onProgress?.(progress);
        return;
      }

      if (typeof data.id !== 'number') return;
      const pending = this.pending.get(data.id);
      if (!pending) return;
      this.pending.delete(data.id);

      if (data.error) {
        pending.reject(new Error(data.error));
      } else if (data.audio) {
        pending.resolve({
          audio: data.audio,
          sampleRate: data.sampleRate ?? KITTEN_SAMPLE_RATE,
        });
      } else {
        pending.resolve({ audio: new Float32Array(0), sampleRate: KITTEN_SAMPLE_RATE });
      }
    };

    worker.onerror = () => {
      this.failWorker();
    };
    worker.onmessageerror = () => {
      this.failWorker();
    };

    this.worker = worker;
    return worker;
  }

  private failWorker(): void {
    const worker = this.worker;
    this.worker = null;
    if (worker) worker.terminate();
    for (const pending of this.pending.values()) {
      pending.reject(new Error('The voice worker stopped unexpectedly.'));
    }
    this.pending.clear();
  }

  /** Warms the model up so the first spoken summary starts quickly. */
  async preload(onProgress?: (progress: VoiceProgress) => void): Promise<void> {
    const worker = this.spawnWorker();
    if (!worker) {
      const engine = await this.local();
      if (onProgress) await engine.synthesize('', { onProgress });
      return;
    }

    await new Promise<void>((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, {
        resolve: () => resolve(),
        reject,
        onProgress,
      });
      try {
        worker.postMessage({ type: 'load', id });
      } catch (error) {
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  /**
   * Speaks `text`. Returns immediately with a handle; await `finished` to know
   * when the voice has stopped.
   */
  speak(text: string, options: SpeakOptions = {}): SpeechHandle {
    const trimmed = text.trim();
    const session = ++this.session;
    let stopped = false;

    const finished = (async () => {
      if (!trimmed) return;
      let clip: SpokenClip | null = null;
      try {
        clip = await this.synthesize(trimmed, options);
      } catch (error) {
        if (stopped || (error as Error)?.name === 'AbortError') return;
        throw error;
      }
      if (stopped || session !== this.session || !clip || clip.audio.length === 0) return;
      options.onPlaybackStart?.();
      await this.play(clip, session);
    })();

    return {
      finished,
      stop: () => {
        if (stopped) return;
        stopped = true;
        this.session += 1;
        this.cancelSynthesis();
        this.haltPlayback();
      },
    };
  }

  /** Stops any speech in progress. */
  stop(): void {
    this.session += 1;
    this.cancelSynthesis();
    this.haltPlayback();
  }

  /**
   * Synthesizes text WITHOUT playing it. The reader's page pipeline uses this
   * to cache whole pages of audio (including the next page, prefetched in
   * parallel while the current one plays) before any speaker makes a sound.
   */
  synthesizeOnly(text: string, options: SpeakOptions = {}): Promise<SpokenClip> {
    return this.synthesize(text.trim(), options);
  }

  /**
   * Plays a prepared clip, optionally resuming from `offsetSamples`.
   * Resolves `'completed'` when the clip plays out, or `'stopped'` when
   * `stop()`/`pausePlayback()` interrupts it.
   */
  async playClip(
    clip: SpokenClip,
    opts: { offsetSamples?: number } = {}
  ): Promise<'completed' | 'stopped'> {
    const session = ++this.session;
    this.haltPlayback();
    if (clip.audio.length === 0) return 'completed';

    const context = this.audioContext();
    if (context.state === 'suspended') await context.resume();
    if (session !== this.session) return 'stopped';

    const total = clip.audio.length;
    const offset = Math.max(0, Math.min(total, Math.floor(opts.offsetSamples ?? 0)));
    if (offset >= total) return 'completed';

    const buffer = context.createBuffer(1, total, clip.sampleRate);
    // A fresh Float32Array is guaranteed to be backed by a plain ArrayBuffer,
    // which is what copyToChannel requires.
    const samples = new Float32Array(clip.audio);
    buffer.copyToChannel(samples, 0);

    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);

    this.playingClip = { audio: samples, sampleRate: clip.sampleRate };
    this.playingOffset = offset;
    this.playingStartedAt = context.currentTime;

    return new Promise<'completed' | 'stopped'>((resolve) => {
      let done = false;
      const finish = (result: 'completed' | 'stopped') => {
        if (done) return;
        done = true;
        if (this.source === source) this.source = null;
        if (this.endPlayback === endPlayback) this.endPlayback = null;
        resolve(result);
      };
      // A stop() bumps the session before halting, so the session captured at
      // start tells an interrupted run from one that simply played out.
      const endPlayback = () => finish(session === this.session ? 'completed' : 'stopped');
      this.source = source;
      this.endPlayback = endPlayback;
      source.onended = endPlayback;
      source.start(0, offset / clip.sampleRate);
    });
  }

  /** Live position of whatever is playing right now (for progress bars). */
  playbackInfo(): { totalSamples: number; samples: number; sampleRate: number } | null {
    const clip = this.playingClip;
    if (!clip || !this.source || !this.context) return null;
    const elapsed = Math.max(0, this.context.currentTime - this.playingStartedAt);
    const samples = Math.min(
      clip.audio.length,
      this.playingOffset + Math.floor(elapsed * clip.sampleRate)
    );
    return {
      totalSamples: clip.audio.length,
      samples,
      sampleRate: clip.sampleRate,
    };
  }

  /**
   * Pauses playback and returns where to resume: the clip that was playing
   * plus the sample offset inside it (rewound ~50 ms so no word is clipped).
   */
  pausePlayback(): { offsetSamples: number } | null {
    const info = this.playbackInfo();
    this.stop();
    if (!info || info.samples <= 0) return null;
    return { offsetSamples: Math.max(0, info.samples - 1200) };
  }

  /** Streaming speak: plays audio chunks as they're synthesized (low latency). */
  speakStream(text: string, options: SpeakOptions = {}): SpeechHandle {
    const trimmed = text.trim();
    const session = ++this.session;
    let stopped = false;

    const finished = (async () => {
      if (!trimmed) return;
      try {
        const engine = await this.getEngine();
        const context = this.audioContext();
        if (context.state === 'suspended') await context.resume();

        let firstChunk = true;
        for await (const chunk of engine.synthesizeStream(trimmed, options)) {
          if (stopped || session !== this.session) return;
          if (chunk.length === 0) continue;

          if (firstChunk) {
            options.onPlaybackStart?.();
            firstChunk = false;
          }

          // Play chunk immediately
          await this.playChunk(chunk, KITTEN_SAMPLE_RATE, session);
        }
      } catch (error) {
        if (stopped || (error as Error)?.name === 'AbortError') return;
        throw error;
      }
    })();

    return {
      finished,
      stop: () => {
        if (stopped) return;
        stopped = true;
        this.session += 1;
        this.cancelSynthesis();
        this.haltPlayback();
      },
    };
  }

  private async getEngine(): Promise<import('./kittenTts').KittenTts> {
    const worker = this.spawnWorker();
    if (!worker) {
      return this.local();
    }
    // For streaming, we need the local engine (worker doesn't support streaming yet)
    return this.local();
  }

  private async playChunk(chunk: Float32Array, sampleRate: number, session: number): Promise<void> {
    const context = this.audioContext();
    if (context.state === 'suspended') await context.resume();
    if (session !== this.session) return;
    this.playingClip = null;

    return new Promise<void>((resolve) => {
      const buffer = context.createBuffer(1, chunk.length, sampleRate);
      const samples = new Float32Array(chunk.length);
      samples.set(chunk);
      buffer.copyToChannel(samples, 0);

      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);

      const finish = () => {
        if (this.source === source) this.source = null;
        resolve();
      };

      this.source = source;
      source.onended = finish;
      source.start();
    });
  }

  private async synthesize(
    text: string,
    options: SpeakOptions
  ): Promise<SpokenClip> {
    const worker = this.spawnWorker();
    if (!worker) {
      const engine = await this.local();
      const audio = await engine.synthesize(text, options);
      return { audio, sampleRate: KITTEN_SAMPLE_RATE };
    }

    const id = this.nextId++;
    return new Promise<SpokenClip>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onProgress: options.onProgress });
      try {
        worker.postMessage({
          type: 'speak',
          id,
          text,
          voice: options.voice,
          speed: options.speed,
        });
      } catch (error) {
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  private cancelSynthesis(): void {
    if (this.pending.size > 0) {
      for (const pending of this.pending.values()) pending.reject(abortError());
      this.pending.clear();
    }
    // A worker running ONNX cannot be interrupted politely — restart it. The
    // weights stay in the browser cache, so the next run is cheap.
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }

  private local(): Promise<import('./kittenTts').KittenTts> {
    if (!this.localEngine) {
      this.localEngine = import('./kittenTts')
        .then((module) => module.KittenTts.load())
        .catch((error: unknown) => {
          this.localEngine = null;
          throw error;
        });
    }
    return this.localEngine;
  }

  private audioContext(): AudioContext {
    if (this.context) return this.context;
    const Ctor: AudioContextConstructor | undefined =
      typeof window !== 'undefined'
        ? window.AudioContext ??
          (window as unknown as { webkitAudioContext?: AudioContextConstructor })
            .webkitAudioContext
        : undefined;
    if (!Ctor) throw new Error('This browser cannot play audio.');
    this.context = new Ctor();
    return this.context;
  }

  private async play(clip: SpokenClip, session: number): Promise<void> {
    const context = this.audioContext();
    if (context.state === 'suspended') await context.resume();
    if (session !== this.session) return;
    this.playingClip = null;

    const buffer = context.createBuffer(1, clip.audio.length, clip.sampleRate);
    const samples = new Float32Array(clip.audio.length);
    samples.set(clip.audio);
    buffer.copyToChannel(samples, 0);

    await new Promise<void>((resolve) => {
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);

      const finish = () => {
        if (this.source === source) this.source = null;
        if (this.endPlayback === finish) this.endPlayback = null;
        resolve();
      };

      this.source = source;
      this.endPlayback = finish;
      source.onended = finish;
      source.start();
    });
  }

  private haltPlayback(): void {
    const source = this.source;
    this.source = null;
    this.playingClip = null;
    if (source) {
      try {
        source.stop();
      } catch {
        // Already stopped.
      }
    }
    const finish = this.endPlayback;
    this.endPlayback = null;
    finish?.();
  }

  dispose(): void {
    this.stop();
    if (this.context) {
      void this.context.close().catch(() => undefined);
      this.context = null;
    }
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }
}

let client: KittenVoiceClient | null = null;

/** Shared voice client — one worker, one AudioContext. */
export function getKittenVoice(): KittenVoiceClient {
  if (!client) client = new KittenVoiceClient();
  return client;
}

export type { KittenVoiceClient };
