/**
 * Main-thread client for the on-device summarizer.
 *
 * Inference itself already runs off-thread: wllama owns a worker that drives
 * the wasm runtime, so the reader stays responsive while a summary is written.
 * The model is loaded once per session and reused by every summary.
 */
import {
  BookSummarizer,
  type SummarizerProgress,
  type SummaryRequest,
} from './summarizerCore';

let engine: Promise<BookSummarizer> | null = null;

function load(onProgress?: (progress: SummarizerProgress) => void): Promise<BookSummarizer> {
  if (!engine) {
    engine = BookSummarizer.load(onProgress).catch((error: unknown) => {
      engine = null;
      throw error;
    });
  }
  return engine;
}

/** Writes a summary of `request` entirely on this device. */
export async function summarizeBook(
  request: SummaryRequest,
  onProgress?: (progress: SummarizerProgress) => void
): Promise<string> {
  if (!request.excerpt.trim()) throw new Error('There is nothing to summarize yet.');
  const summarizer = await load(onProgress);
  return summarizer.summarize(request, onProgress);
}
