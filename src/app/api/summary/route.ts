import { NextRequest, NextResponse } from 'next/server';

/**
 * Server-side proxy for the NVIDIA NIM summarizer (Nemotron 3.5 Lightning).
 *
 * The API key lives ONLY on the server (`NVIDIA_NIM_API_KEY` in .env.local);
 * the browser never sees it. One request in flight at a time — the client
 * queues its six-page chunks, so the summarizer reads the book like the TTS
 * voice does, one chunk at a time.
 */

export const runtime = 'nodejs';

const NIM_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';
const NIM_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';
const MAX_CHUNK_CHARS = 9000;
// Nemotron can take 10-20s per chunk with its reasoning budget; 60s is a
// hard ceiling so a hung upstream call can never wedge the queue forever.
const UPSTREAM_TIMEOUT_MS = 60_000;
// Two chunks in flight at once: the prefetch window fills faster while the
// NIM key's free tier comfortably handles the modest parallelism.
const MAX_CONCURRENT = 2;

// Nemotron is a reasoning model: it spends a large hidden budget on
// reasoning_content before writing the answer. A small max_tokens leaves
// nothing for the summary itself (finish_reason=length, empty content).
// 4096 measured to comfortably fit reasoning plus a 3-5 sentence summary.
const MAX_OUTPUT_TOKENS = 4096;

const SYSTEM_PROMPT =
  'You are a precise literary summarizer. Summarize the given passage of the book ' +
  'faithfully and concisely in plain prose. Keep only facts, names and events that ' +
  'appear in the passage — never invent details. When continuation notes from earlier ' +
  'passages are provided, weave them in so the summaries read as one coherent account ' +
  'of the whole book rather than disconnected fragments.';

// Semaphore: at most MAX_CONCURRENT upstream calls run at once. Extra
// requests wait in a FIFO queue instead of being rejected, so the client's
// prefetch window and on-demand requests all eventually complete.
let active = 0;
const waitQueue: Array<() => void> = [];

async function acquireTurn(): Promise<void> {
  if (active < MAX_CONCURRENT) {
    active++;
    return;
  }
  return new Promise<void>((resolve) => {
    waitQueue.push(() => {
      active++;
      resolve();
    });
  });
}

function releaseTurn(): void {
  active--;
  const next = waitQueue.shift();
  if (next) next();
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

  let body: { title?: string; author?: string; chunk?: string; continuation?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const chunk = (body.chunk ?? '').trim().slice(0, MAX_CHUNK_CHARS);
  if (!chunk) {
    return NextResponse.json({ error: 'There is nothing to summarize yet.' }, { status: 400 });
  }

  // Serialize: wait for a free upstream slot instead of rejecting.
  await acquireTurn();

  const title = (body.title ?? '').trim();
  const author = (body.author ?? '').trim();
  const continuation = (body.continuation ?? '').trim().slice(0, 3000);
  const user =
    `Book: ${title}${author ? ` by ${author}` : ''}\n\n` +
    (continuation
      ? `Notes written so far from earlier parts of this book (keep the story consistent):\n${continuation}\n\n`
      : '') +
    `Summarize this passage of the book in 3-5 sentences:\n\n${chunk}`;

  try {
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    req.signal.addEventListener('abort', onAbort);
    // Hard ceiling: a hung upstream call releases the slot after 60s.
    const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

    const upstream = await fetch(NIM_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        model: NIM_MODEL,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: user },
        ],
        max_tokens: MAX_OUTPUT_TOKENS,
        temperature: 0.2,
        top_p: 0.9,
        stream: false,
      }),
      signal: controller.signal,
    });

    req.signal.removeEventListener('abort', onAbort);
    clearTimeout(timeout);

    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => '');
      return NextResponse.json(
        {
          error: `The summarizer service responded with ${upstream.status}.${detail ? ` ${detail.slice(0, 300)}` : ''}`,
        },
        { status: 502 }
      );
    }

    const data = (await upstream.json()) as {
      choices?: { message?: { content?: string }; finish_reason?: string }[];
    };
    const choice = data.choices?.[0];
    const text = (choice?.message?.content ?? '').trim();
    if (!text) {
      // Nemotron can exhaust its token budget purely on hidden reasoning.
      const detail =
        choice?.finish_reason === 'length'
          ? 'The summarizer used its whole budget thinking and wrote nothing — try again.'
          : 'The summarizer returned an empty summary.';
      return NextResponse.json({ error: detail }, { status: 502 });
    }
    return NextResponse.json({ text });
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      return NextResponse.json({ error: 'Request cancelled.' }, { status: 499 });
    }
    return NextResponse.json(
      { error: 'Could not reach the summarizer service. Check the network and try again.' },
      { status: 502 }
    );
  } finally {
    releaseTurn();
  }
}