'use client';

import { extractCompleteSentences } from './speechChunks';

/**
 * NVIDIA NIM summarizer client (server proxy at /api/summary).
 *
 * - Supports real-time SSE token streaming (`summarizeChunkStream`) so words
 *   appear immediately and TTS can begin speaking sentence 1 while the rest
 *   streams in.
 * - Per-spread summaries are persisted in localStorage by `useSpreadSummaries`;
 *   `AISummaryPanel` persists its overview via `summaryCache.ts`.
 * - The API key stays strictly on the server inside `/api/summary`.
 */

export interface SummaryChunk {
  index: number;
  text: string;
}

export interface SummarizeChunkArgs {
  title: string;
  author?: string;
  chunk: string;
  continuation?: string;
  priority?: 'high' | 'low';
  signal?: AbortSignal;
}

export interface SummarizeChunkStreamArgs extends SummarizeChunkArgs {
  onDelta?: (delta: string, accumulated: string) => void;
  onSentence?: (sentence: string) => void;
}

export class SummaryApiError extends Error {}

const CLIENT_TIMEOUT_MS = 75_000;

async function fetchSummaryResponse(
  args: SummarizeChunkArgs,
  stream: boolean
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);
  const onExternalAbort = () => controller.abort();
  if (args.signal?.aborted) {
    clearTimeout(timer);
    throw new SummaryApiError('Request cancelled.');
  }
  args.signal?.addEventListener('abort', onExternalAbort);

  try {
    const res = await fetch('/api/summary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: args.title,
        author: args.author,
        chunk: args.chunk,
        continuation: args.continuation,
        stream,
        priority: args.priority ?? 'high',
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as {
        error?: string;
        message?: string;
      } | null;
      if (res.status === 429 && data?.message) throw new SummaryApiError(data.message);
      throw new SummaryApiError(data?.error ?? `The summarizer failed with status ${res.status}.`);
    }
    return res;
  } catch (err) {
    if (err instanceof SummaryApiError) throw err;
    if ((err as Error)?.name === 'AbortError') {
      throw new SummaryApiError(
        args.signal?.aborted
          ? 'Request cancelled.'
          : 'The summarizer took too long. Check the network and try again.'
      );
    }
    throw new SummaryApiError('Could not reach the summarizer service. Check the network and try again.');
  } finally {
    clearTimeout(timer);
    args.signal?.removeEventListener('abort', onExternalAbort);
  }
}

/** One chunk through the server proxy (non-streaming JSON). */
export async function summarizeChunk(args: SummarizeChunkArgs): Promise<string> {
  const res = await fetchSummaryResponse(args, false);
  const data = (await res.json().catch(() => null)) as { text?: string; error?: string } | null;
  const text = data?.text?.trim();
  if (!text) throw new SummaryApiError(data?.error ?? 'The summarizer returned an empty summary.');
  return text;
}

/**
 * Streams a summary via SSE, invoking `onDelta` on every token chunk and
 * `onSentence` as each complete sentence arrives so TTS can start early.
 */
export async function summarizeChunkStream(args: SummarizeChunkStreamArgs): Promise<string> {
  const res = await fetchSummaryResponse(args, true);
  const contentType = res.headers.get('content-type') ?? '';

  // Graceful fallback if the response is plain JSON (e.g. proxy or test mock).
  if (!contentType.includes('text/event-stream') || !res.body) {
    const data = (await res.json().catch(() => null)) as { text?: string; error?: string } | null;
    const text = data?.text?.trim() ?? '';
    if (!text) throw new SummaryApiError(data?.error ?? 'The summarizer returned an empty summary.');
    args.onDelta?.(text, text);
    const { sentences, remainder } = extractCompleteSentences(text);
    for (const s of sentences) args.onSentence?.(s);
    const tail = remainder.trim();
    if (tail) args.onSentence?.(tail);
    return text;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let sseBuffer = '';
  let fullText = '';
  let sentenceBuffer = '';
  let doneText = '';

  const onAbort = () => {
    void reader.cancel().catch(() => undefined);
  };
  args.signal?.addEventListener('abort', onAbort);

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      sseBuffer += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = sseBuffer.indexOf('\n')) !== -1) {
        const line = sseBuffer.slice(0, nl).trim();
        sseBuffer = sseBuffer.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload) continue;
        const evt = JSON.parse(payload) as {
          delta?: string;
          done?: boolean;
          text?: string;
          error?: string;
        };
        if (evt.error) throw new SummaryApiError(evt.error);
        if (evt.delta) {
          fullText += evt.delta;
          sentenceBuffer += evt.delta;
          args.onDelta?.(evt.delta, fullText);
          const { sentences, remainder } = extractCompleteSentences(sentenceBuffer);
          sentenceBuffer = remainder;
          for (const s of sentences) args.onSentence?.(s);
        }
        if (evt.done && evt.text) doneText = evt.text;
      }
    }
  } catch (err) {
    if (err instanceof SummaryApiError) throw err;
    if (args.signal?.aborted || (err as Error)?.name === 'AbortError') {
      throw new SummaryApiError('Request cancelled.');
    }
    throw new SummaryApiError('Lost connection while streaming the summary.');
  } finally {
    args.signal?.removeEventListener('abort', onAbort);
    reader.releaseLock();
  }

  const tail = sentenceBuffer.trim();
  if (tail) args.onSentence?.(tail);

  const finalText = (doneText || fullText).trim();
  if (!finalText) throw new SummaryApiError('The summarizer returned an empty summary.');
  return finalText;
}

/**
 * Walks pages chunk by chunk and yields each completed summary.
 */
export async function* summarizeBookChunks(
  pages: { paragraphs: string[] }[],
  meta: { title: string; author?: string },
  options: { chunkPages?: number; signal?: AbortSignal } = {}
): AsyncGenerator<SummaryChunk, void, void> {
  const chunkPages = options.chunkPages ?? 6;
  const signal = options.signal;

  let continuation = '';
  let index = 0;
  while (index < pages.length) {
    if (signal?.aborted) return;

    const parts: string[] = [];
    for (let i = index; i < Math.min(index + chunkPages, pages.length); i++) {
      const text = (pages[i]?.paragraphs ?? []).join(' ').trim();
      if (text) parts.push(text);
    }
    index += chunkPages;
    const chunk = parts.join(' ').replace(/\s+/g, ' ').trim();
    if (!chunk) continue;

    const text = await summarizeChunk({
      title: meta.title,
      author: meta.author,
      chunk: chunk.slice(0, 9000),
      continuation,
      signal,
    });

    continuation = (continuation ? `${continuation} ` : '') + text;
    if (continuation.length > 800) continuation = continuation.slice(-800);

    yield { index: index - 1, text };
  }
}
