import { NextRequest, NextResponse } from 'next/server';

/**
 * Server-side proxy for the NVIDIA NIM summarizer (Nemotron 3.5 Lightning).
 *
 * - Keeps `NVIDIA_NIM_API_KEY` strictly on the server.
 * - Uses `chat_template_kwargs: { enable_thinking: false }` with a compact
 *   max_tokens budget for fast, direct summaries, falling back automatically
 *   to reasoning mode if the endpoint rejects the param (HTTP 400) or returns
 *   an empty length-truncated completion.
 * - Supports real-time SSE streaming (`stream: true`) so words appear in the
 *   UI within a few hundred milliseconds and TTS can begin on sentence 1.
 * - Prioritizes active displayed-page requests (`priority: 'high'`) ahead of
 *   background prefetches (`priority: 'low'`) in the 2-slot semaphore queue.
 */

export const runtime = 'nodejs';

const NIM_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';
const NIM_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';
const MAX_CHUNK_CHARS = 9000;
const UPSTREAM_TIMEOUT_MS = 60_000;
const MAX_CONCURRENT = 2;
const FAST_OUTPUT_TOKENS = 320;
const FALLBACK_OUTPUT_TOKENS = 4096;
const RETRY_429_DEFAULT_MS = 650;
const RETRY_429_MAX_MS = 2000;

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function retryAfterMs(res: Response): number {
  const raw = res.headers.get('retry-after');
  const secs = raw ? Number(raw) : NaN;
  if (Number.isFinite(secs) && secs > 0) {
    return Math.min(Math.round(secs * 1000), RETRY_429_MAX_MS);
  }
  return RETRY_429_DEFAULT_MS;
}

const SYSTEM_PROMPT =
  'You are a precise literary summarizer. Summarize ONLY the given passage (the exact ' +
  'page or spread currently on screen) faithfully and concisely in 2-4 crisp sentences ' +
  'of plain prose. Report ONLY facts, names, and details explicitly printed in the passage ' +
  '— NEVER infer or recall plot events from memory, and NEVER summarize chapters that are ' +
  'merely named in a table of contents. If prose, dialogue, a letter, an epigraph, or a ' +
  'preface appears anywhere alongside title, publisher, or illustration lines, ignore those ' +
  'headers and summarize that printed prose. If the passage contains only a title page, ' +
  'dedication, publisher imprint, table of contents, or illustration captions with no prose, ' +
  'state ONLY the exact printed details (title, author, edition, publisher, year, ' +
  'dedication, or exact chapter titles listed) in 1-2 factual sentences — never output ' +
  'generic filler like "This page contains front matter and illustration captions." ' +
  'If a short note from the previous page is provided, use it only for continuity of ' +
  'names and pronouns without repeating it.';

type Priority = 'high' | 'low';

let active = 0;
const waitQueue: Array<{ start: () => void; priority: Priority }> = [];

async function acquireTurn(priority: Priority, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return false;
  if (active < MAX_CONCURRENT) {
    active++;
    return true;
  }
  return new Promise<boolean>((resolve) => {
    const onAbort = () => {
      const idx = waitQueue.indexOf(item);
      if (idx !== -1) waitQueue.splice(idx, 1);
      resolve(false);
    };
    const item = {
      priority,
      start: () => {
        signal?.removeEventListener('abort', onAbort);
        if (signal?.aborted) {
          const next = waitQueue.shift();
          if (next) next.start();
          resolve(false);
          return;
        }
        active++;
        resolve(true);
      },
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    if (priority === 'high') {
      let at = 0;
      while (at < waitQueue.length && waitQueue[at].priority === 'high') at++;
      waitQueue.splice(at, 0, item);
    } else {
      waitQueue.push(item);
    }
  });
}

function releaseTurn(): void {
  active--;
  const next = waitQueue.shift();
  if (next) next.start();
}

function encodeSse(event: Record<string, unknown>): Uint8Array {
  return new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`);
}

async function readNimSse(
  body: ReadableStream<Uint8Array>,
  onDelta: (delta: string) => void
): Promise<{ text: string; finishReason: string | null }> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let finishReason: string | null = null;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const parsed = JSON.parse(payload) as {
            choices?: Array<{
              delta?: { content?: string };
              finish_reason?: string | null;
            }>;
          };
          const choice = parsed.choices?.[0];
          const delta = choice?.delta?.content ?? '';
          if (delta) {
            text += delta;
            onDelta(delta);
          }
          if (choice?.finish_reason) finishReason = choice.finish_reason;
        } catch {
          // Ignore malformed keepalive chunks.
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  return { text: text.trim(), finishReason };
}

export async function POST(req: NextRequest) {
  const apiKey = process.env.NVIDIA_NIM_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          'Summaries need an NVIDIA NIM API key. Copy .env.example to .env.local, set NVIDIA_NIM_API_KEY (free at build.nvidia.com), and restart the dev server.',
      },
      { status: 503 }
    );
  }

  let body: {
    title?: string;
    author?: string;
    chunk?: string;
    continuation?: string;
    stream?: boolean;
    priority?: Priority;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const chunk = (body.chunk ?? '').trim().slice(0, MAX_CHUNK_CHARS);
  if (!chunk) {
    return NextResponse.json({ error: 'There is nothing to summarize yet.' }, { status: 400 });
  }

  const wantsStream = Boolean(body.stream);
  const priority: Priority = body.priority === 'low' ? 'low' : 'high';

  const acquired = await acquireTurn(priority, req.signal);
  if (!acquired) {
    return NextResponse.json({ error: 'Request cancelled.' }, { status: 499 });
  }

  const title = (body.title ?? '').trim();
  const author = (body.author ?? '').trim();
  const continuation = (body.continuation ?? '').trim().slice(0, 800);
  const user =
    `Book: ${title}${author ? ` by ${author}` : ''}\n\n` +
    (continuation
      ? `Previous page context (continuity only, do not repeat):\n${continuation}\n\n`
      : '') +
    `Using strictly the printed text below (ignore all outside knowledge of this book), ` +
    `summarize the passage in 2-4 crisp sentences in your own words (without copying sentences verbatim). ` +
    `If it contains only a title page, publisher details, illustration captions, or a table of contents ` +
    `with no narrative prose, briefly list only the exact titles, credits, or captions printed below:\n\n${chunk}`;

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let released = false;

  const cleanup = () => {
    if (released) return;
    released = true;
    req.signal.removeEventListener('abort', onAbort);
    if (timeout) clearTimeout(timeout);
    releaseTurn();
  };

  const callNim = async (fastMode: boolean, stream: boolean) => {
    const payload: Record<string, unknown> = {
      model: NIM_MODEL,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: user },
      ],
      max_tokens: fastMode ? FAST_OUTPUT_TOKENS : FALLBACK_OUTPUT_TOKENS,
      temperature: 0.05,
      top_p: 0.9,
      stream,
    };
    if (fastMode) {
      payload.chat_template_kwargs = { enable_thinking: false };
    }
    return fetch(NIM_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: stream ? 'text/event-stream' : 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  };

  try {
    if (req.signal.aborted) {
      cleanup();
      return NextResponse.json({ error: 'Request cancelled.' }, { status: 499 });
    }
    req.signal.addEventListener('abort', onAbort);
    timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

    let usedFast = true;
    let upstream = await callNim(true, wantsStream);
    if (upstream.status === 400 && !req.signal.aborted) {
      usedFast = false;
      upstream = await callNim(false, wantsStream);
    }

    // Retry once on transient upstream rate limiting (429) with a short abortable pause.
    if (upstream.status === 429 && !controller.signal.aborted) {
      const waitMs = retryAfterMs(upstream);
      await upstream.body?.cancel().catch(() => undefined);
      await sleepAbortable(waitMs, controller.signal);
      if (controller.signal.aborted) {
        cleanup();
        return NextResponse.json({ error: 'Request cancelled.' }, { status: 499 });
      }
      upstream = await callNim(usedFast, wantsStream);
    }

    if (upstream.status === 429) {
      await upstream.body?.cancel().catch(() => undefined);
      cleanup();
      return NextResponse.json(
        {
          error: 'The summarizer is briefly rate-limited.',
          message: 'The summarizer is briefly rate-limited. Wait a moment and press Summarize to retry.',
        },
        { status: 429 }
      );
    }

    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => '');
      cleanup();
      return NextResponse.json(
        {
          error: `The summarizer service responded with ${upstream.status}.${detail ? ` ${detail.slice(0, 300)}` : ''}`,
        },
        { status: 502 }
      );
    }

    if (wantsStream && upstream.body) {
      const initialBody = upstream.body;
      const sseStream = new ReadableStream<Uint8Array>({
        async start(streamCtrl) {
          const safeEnqueue = (evt: Record<string, unknown>) => {
            try {
              streamCtrl.enqueue(encodeSse(evt));
            } catch {
              // Client closed stream.
            }
          };

          try {
            let result = await readNimSse(initialBody, (delta) => {
              safeEnqueue({ delta });
            });

            if (
              !result.text &&
              usedFast &&
              result.finishReason === 'length' &&
              !controller.signal.aborted
            ) {
              const fallback = await callNim(false, true);
              if (fallback.ok && fallback.body) {
                result = await readNimSse(fallback.body, (delta) => {
                  safeEnqueue({ delta });
                });
              }
            }

            if (controller.signal.aborted) return;

            if (!result.text) {
              safeEnqueue({
                error:
                  result.finishReason === 'length'
                    ? 'The summarizer used its whole budget thinking and wrote nothing — try again.'
                    : 'The summarizer returned an empty summary.',
              });
            } else {
              safeEnqueue({ done: true, text: result.text });
            }
          } catch (err) {
            if (!controller.signal.aborted && (err as Error)?.name !== 'AbortError') {
              safeEnqueue({
                error: 'Could not reach the summarizer service. Check the network and try again.',
              });
            }
          } finally {
            cleanup();
            try {
              streamCtrl.close();
            } catch {
              // Already closed/cancelled.
            }
          }
        },
        cancel() {
          controller.abort();
          cleanup();
        },
      });

      return new Response(sseStream, {
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        },
      });
    }

    // Non-streaming JSON path (kept for compatibility and simple clients).
    let data = (await upstream.json()) as {
      choices?: { message?: { content?: string }; finish_reason?: string }[];
    };
    let choice = data.choices?.[0];
    let text = (choice?.message?.content ?? '').trim();

    if (!text && usedFast && choice?.finish_reason === 'length' && !req.signal.aborted) {
      upstream = await callNim(false, false);
      if (upstream.ok) {
        data = (await upstream.json()) as {
          choices?: { message?: { content?: string }; finish_reason?: string }[];
        };
        choice = data.choices?.[0];
        text = (choice?.message?.content ?? '').trim();
      }
    }

    cleanup();

    if (!text) {
      const detail =
        choice?.finish_reason === 'length'
          ? 'The summarizer used its whole budget thinking and wrote nothing — try again.'
          : 'The summarizer returned an empty summary.';
      return NextResponse.json({ error: detail }, { status: 502 });
    }
    return NextResponse.json({ text });
  } catch (err) {
    cleanup();
    if ((err as Error)?.name === 'AbortError') {
      return NextResponse.json({ error: 'Request cancelled.' }, { status: 499 });
    }
    return NextResponse.json(
      { error: 'Could not reach the summarizer service. Check the network and try again.' },
      { status: 502 }
    );
  }
}
