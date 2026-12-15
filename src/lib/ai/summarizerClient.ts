/**
 * Main-thread client. Single-flight guard prevents two summaries interleaving on
 * one runtime; AbortSignal cancels on reader close; extractive fallback keeps the
 * feature working with zero download when the model cannot load.
 */
import { BookSummarizer, extractiveSummary, type SummarizerProgress, type SummaryRequest, type SummarizerProgressEvent } from './summarizerCore';

let engine: Promise<BookSummarizer> | null = null;
let inFlight = false;

function load(onProgress?: (p: SummarizerProgress) => void): Promise<BookSummarizer> {
  if (!engine) {
    engine = BookSummarizer.load(onProgress).catch((error: unknown) => { engine = null; throw error; });
  }
  return engine;
}

export async function summarizeBook(
  request: SummaryRequest,
  onProgress?: (p: SummarizerProgress) => void,
  signal?: AbortSignal
): Promise<string> {
  if (!request.excerpt.trim()) throw new Error('There is nothing to summarize yet.');
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  if (inFlight) throw new Error('A summary is already being written — please wait for it to finish.');
  inFlight = true;
  try {
    let summarizer: BookSummarizer;
    try {
      summarizer = await load(onProgress);
    } catch {
      return extractiveSummary(request.excerpt);
    }
    return await summarizer.summarize(request, onProgress, signal);
  } finally {
    inFlight = false;
  }
}

export async function* summarizeBookStream(
  request: SummaryRequest,
  onProgress?: (p: SummarizerProgress) => void,
  onPartial?: (event: SummarizerProgressEvent) => void,
  signal?: AbortSignal
): AsyncGenerator<string, string, void> {
  if (!request.excerpt.trim()) throw new Error('There is nothing to summarize yet.');
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  if (inFlight) throw new Error('A summary is already being written — please wait for it to finish.');
  inFlight = true;
  try {
    let summarizer: BookSummarizer;
    try {
      summarizer = await load(onProgress);
    } catch {
      // For streaming fallback, we can't use extractive easily, so throw
      throw new Error('Model unavailable; extractive summary not supported in streaming mode');
    }
    for await (const partial of summarizer.summarizeStream(request, onProgress, onPartial, signal)) {
      yield partial;
    }
  } finally {
    inFlight = false;
  }
  return '';
}

/**
 * Proportional streaming summary: yields { done, total, text } after every
 * passage, so progress reflects chapters actually processed and coverage
 * scales with book length. Falls back to a one-shot extractive summary if
 * the model cannot load.
 */
export async function* summarizeBookStreamProportional(
  request: SummaryRequest,
  onProgress?: (p: SummarizerProgress) => void,
  signal?: AbortSignal
): AsyncGenerator<{ done: number; total: number; text: string }> {
  if (!request.excerpt.trim()) throw new Error('There is nothing to summarize yet.');
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  if (inFlight) throw new Error('A summary is already being written — please wait for it to finish.');
  inFlight = true;
  try {
    let summarizer: BookSummarizer;
    try {
      summarizer = await load(onProgress);
    } catch {
      yield { done: 1, total: 1, text: extractiveSummary(request.excerpt) };
      return;
    }
    yield* summarizer.summarizeProportional(request, signal);
  } finally {
    inFlight = false;
  }
}