'use client';

/**
 * NVIDIA NIM summarizer client (server proxy at /api/summary).
 *
 * Summaries the book six pages at a time — the same windowed cadence as the
 * TTS voice — with a running continuation note so later chunks stay consistent
 * with earlier ones. Completed chunks are cached in localStorage per book, so
 * a resumed session never re-pays for chunks already written. The API key
 * never reaches the browser; the proxy holds it server-side.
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
  signal?: AbortSignal;
}

export class SummaryApiError extends Error {}

// Client-side ceiling: the server enforces its own 60s upstream timeout, so
// 75s here only fires when the proxy itself is unreachable or wedged. Without
// it a hung request would leave buttons in the busy state forever.
const CLIENT_TIMEOUT_MS = 75_000;

/** One chunk through the server proxy. Throws SummaryApiError with a friendly message. */
export async function summarizeChunk(args: SummarizeChunkArgs): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);
  // Caller's signal (if any) also cancels ours.
  const onExternalAbort = () => controller.abort();
  args.signal?.addEventListener('abort', onExternalAbort);

  let res: Response;
  try {
    res = await fetch('/api/summary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: args.title,
        author: args.author,
        chunk: args.chunk,
        continuation: args.continuation,
      }),
      signal: controller.signal,
    });
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      throw new SummaryApiError('The summarizer took too long. Check the network and try again.');
    }
    throw new SummaryApiError('Could not reach the summarizer service. Check the network and try again.');
  } finally {
    clearTimeout(timer);
    args.signal?.removeEventListener('abort', onExternalAbort);
  }

  const data = (await res.json().catch(() => null)) as { text?: string; error?: string; message?: string } | null;
  if (!res.ok) {
    if (res.status === 429 && data?.message) throw new SummaryApiError(data.message);
    throw new SummaryApiError(data?.error ?? `The summarizer failed with status ${res.status}.`);
  }
  const text = data?.text?.trim();
  if (!text) throw new SummaryApiError('The summarizer returned an empty summary.');
  return text;
}

/**
 * Walks the whole book chunk by chunk (six pages per chunk by default),
 * yields each completed chunk as it lands, and keeps a running continuation
 * note for coherence. Cancels cleanly via the AbortSignal.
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
    if (continuation.length > 3000) continuation = continuation.slice(-3000);

    yield { index: index - 1, text };
  }
}