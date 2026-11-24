/**
 * Main-thread client for the on-device summarizer.
 *
 * Inference itself already runs off-thread: wllama owns a worker that drives
 * the wasm runtime, so the reader stays responsive while a summary is written.
 * The model is loaded once per session and reused by every summary.
 */
import {
  BookSummarizer,
  SUMMARIZER_MODEL,
  type SummarizerProgress,
  type SummaryRequest,
} from './summarizerCore';

class BookSummarizerClient {
  private engine: Promise<BookSummarizer> | null = null;

  /** The model shown in the UI. */
  readonly model = SUMMARIZER_MODEL;

  private load(onProgress?: (progress: SummarizerProgress) => void): Promise<BookSummarizer> {
    if (!this.engine) {
      this.engine = BookSummarizer.load(onProgress).catch((error: unknown) => {
        this.engine = null;
        throw error;
      });
    }
    return this.engine;
  }

  /** Downloads (or reuses) the weights so the first summary starts quickly. */
  async preload(onProgress?: (progress: SummarizerProgress) => void): Promise<void> {
    await this.load(onProgress);
  }

  /** Writes a summary of `request` entirely on this device. */
  async summarize(
    request: SummaryRequest,
    options: { onProgress?: (progress: SummarizerProgress) => void } = {}
  ): Promise<string> {
    if (!request.excerpt.trim()) throw new Error('There is nothing to summarize yet.');
    const summarizer = await this.load(options.onProgress);
    return summarizer.summarize(request, options.onProgress);
  }

  /** Releases the wasm runtime; the cached weights make the next load cheap. */
  async dispose(): Promise<void> {
    const pending = this.engine;
    this.engine = null;
    if (pending) {
      const summarizer = await pending.catch(() => null);
      await summarizer?.dispose();
    }
  }
}

let client: BookSummarizerClient | null = null;

/** Shared summarizer client — one loaded model per session. */
export function getBookSummarizer(): BookSummarizerClient {
  if (!client) client = new BookSummarizerClient();
  return client;
}

export type { BookSummarizerClient };
