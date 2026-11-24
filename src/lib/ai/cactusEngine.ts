/**
 * Main-thread client for the on-device summarizer (Cactus Compute "Needle 3").
 *
 * The heavy lifting happens inside a classic worker built from a Blob URL (see
 * `cactusWorkerSource.ts`) so neither Turbopack nor the browser's module
 * loader has to understand the Emscripten glue. This file only speaks the
 * tiny request/response protocol and surfaces download progress.
 *
 * Everything stays on the device: the runtime and the quantized weights are
 * fetched once from Hugging Face, then served from the Cache API.
 */
import { CACTUS_WORKER_SOURCE } from './cactusWorkerSource';

export type DownloadStage = 'runtime' | 'model';

export interface DownloadProgress {
  stage: DownloadStage;
  /** Bytes received so far. */
  loaded: number;
  /** Total bytes when the server reported a length, otherwise 0. */
  total: number;
}

export interface SummarizeOptions {
  /** Upper bound on generated tokens. The default comfortably covers all seven fields. */
  maxNewTokens?: number;
  /** Called while the runtime or the model downloads. */
  onProgress?: (progress: DownloadProgress) => void;
}

interface PendingRequest {
  resolve: (value: string | true) => void;
  reject: (error: Error) => void;
  onProgress?: (progress: DownloadProgress) => void;
}

interface WorkerReply {
  id?: number;
  type?: string;
  stage?: DownloadStage;
  got?: number;
  total?: number;
  result?: string | true;
  error?: string;
}

class CactusEngine {
  private worker: Worker | null = null;
  private blobUrl: string | null = null;
  private pending = new Map<number, PendingRequest>();
  private nextId = 1;
  private warmup: Promise<void> | null = null;

  /** True when this environment can spawn a worker at all. */
  get supported(): boolean {
    return typeof window !== 'undefined' && typeof Worker !== 'undefined';
  }

  private spawn(): Worker {
    if (this.worker) return this.worker;
    if (!this.supported) {
      throw new Error('This browser cannot run the on-device summarizer.');
    }

    let url: string;
    try {
      url = URL.createObjectURL(
        new Blob([CACTUS_WORKER_SOURCE], { type: 'text/javascript' })
      );
    } catch {
      throw new Error('The on-device summarizer could not be prepared.');
    }

    let worker: Worker;
    try {
      worker = new Worker(url, { name: 'bibliotheca-cactus' });
    } catch {
      URL.revokeObjectURL(url);
      throw new Error(
        'The on-device summarizer is blocked in this browser (worker policy).'
      );
    }

    this.blobUrl = url;
    this.worker = worker;

    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      const data = event.data;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'progress' && data.stage) {
        const progress: DownloadProgress = {
          stage: data.stage,
          loaded: Number(data.got) || 0,
          total: Number(data.total) || 0,
        };
        for (const request of this.pending.values()) {
          request.onProgress?.(progress);
        }
        return;
      }

      if (typeof data.id !== 'number') return;
      const request = this.pending.get(data.id);
      if (!request) return;
      this.pending.delete(data.id);

      if (data.error) {
        request.reject(new Error(data.error));
      } else {
        request.resolve(data.result ?? true);
      }
    };

    worker.onerror = (event) => {
      const message =
        event.message || 'The on-device summarizer stopped unexpectedly.';
      this.failAll(new Error(message));
    };
    worker.onmessageerror = () => {
      this.failAll(new Error('The on-device summarizer sent an unreadable reply.'));
    };

    return worker;
  }

  private failAll(error: Error): void {
    for (const request of this.pending.values()) request.reject(error);
    this.pending.clear();
    this.dispose();
  }

  private request(
    payload: Record<string, unknown>,
    onProgress?: (progress: DownloadProgress) => void
  ): Promise<string | true> {
    const worker = this.spawn();
    const id = this.nextId++;
    return new Promise<string | true>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onProgress });
      try {
        worker.postMessage({ ...payload, id });
      } catch (error) {
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  /**
   * Downloads (or reuses the cached copy of) the runtime and the model so the
   * first summary does not have to wait. Safe to call repeatedly.
   */
  preload(onProgress?: (progress: DownloadProgress) => void): Promise<void> {
    if (this.warmup) return this.warmup;
    this.warmup = this.request({ type: 'load' }, onProgress)
      .then(() => undefined)
      .catch((error: unknown) => {
        this.warmup = null;
        throw error;
      });
    return this.warmup;
  }

  /** Generates a completion for `prompt` entirely on this device. */
  async summarize(prompt: string, options: SummarizeOptions = {}): Promise<string> {
    const text = prompt.trim();
    if (!text) throw new Error('There is nothing to summarize yet.');

    const result = await this.request(
      {
        type: 'summarize',
        prompt: text,
        maxNewTokens: Math.max(32, Math.min(options.maxNewTokens ?? 384, 1024)),
      },
      options.onProgress
    );
    return typeof result === 'string' ? result.trim() : '';
  }

  /** Clears the model's conversation state. */
  async reset(): Promise<void> {
    if (!this.worker) return;
    try {
      await this.request({ type: 'reset' });
    } catch {
      // A reset failure is not worth surfacing — the next summary still works.
    }
  }

  dispose(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    if (this.blobUrl) {
      URL.revokeObjectURL(this.blobUrl);
      this.blobUrl = null;
    }
    this.pending.clear();
    this.warmup = null;
  }
}

let engine: CactusEngine | null = null;

/** Shared summarizer instance (one worker, one downloaded model). */
export function getCactusEngine(): CactusEngine {
  if (!engine) engine = new CactusEngine();
  return engine;
}

export type { CactusEngine };
