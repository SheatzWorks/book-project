import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const originalEnv = process.env.NVIDIA_NIM_API_KEY;
const originalFetch = globalThis.fetch;

function makeRequest(body: Record<string, unknown>, signal?: AbortSignal) {
  return new NextRequest('http://localhost/api/summary', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
}

describe('POST /api/summary', () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.NVIDIA_NIM_API_KEY = 'test-key';
  });

  afterEach(() => {
    process.env.NVIDIA_NIM_API_KEY = originalEnv;
    globalThis.fetch = originalFetch;
  });

  it('returns 503 when NVIDIA_NIM_API_KEY is missing', async () => {
    delete process.env.NVIDIA_NIM_API_KEY;
    const { POST } = await import('@/app/api/summary/route');
    const res = await POST(makeRequest({ title: 'Book', chunk: 'Some passage.' }));
    expect(res.status).toBe(503);
  });

  it('sends fast non-thinking request first and returns summary', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ choices: [{ message: { content: 'Fast summary.' }, finish_reason: 'stop' }] }),
        { status: 200 }
      )
    );
    globalThis.fetch = fetchMock;
    const { POST } = await import('@/app/api/summary/route');

    const res = await POST(makeRequest({ title: 'Book', chunk: 'Passage text.' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: 'Fast summary.' });

    const sent = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(sent.chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(sent.max_tokens).toBe(320);
  });

  it('falls back once without chat_template_kwargs on HTTP 400', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('unsupported param', { status: 400 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ choices: [{ message: { content: 'Fallback summary.' }, finish_reason: 'stop' }] }),
          { status: 200 }
        )
      );
    globalThis.fetch = fetchMock;
    const { POST } = await import('@/app/api/summary/route');

    const res = await POST(makeRequest({ title: 'Book', chunk: 'Passage text.' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: 'Fallback summary.' });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const retryBody = JSON.parse(fetchMock.mock.calls[1][1].body as string);
    expect(retryBody.chat_template_kwargs).toBeUndefined();
    expect(retryBody.max_tokens).toBe(4096);
  });

  it('falls back once when fast mode truncates with empty content', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ choices: [{ message: { content: '' }, finish_reason: 'length' }] }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ choices: [{ message: { content: 'Recovered summary.' }, finish_reason: 'stop' }] }),
          { status: 200 }
        )
      );
    globalThis.fetch = fetchMock;
    const { POST } = await import('@/app/api/summary/route');

    const res = await POST(makeRequest({ title: 'Book', chunk: 'Passage text.' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: 'Recovered summary.' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('skips upstream fetch for a queued request aborted before acquiring a slot', async () => {
    let active = 0;
    let peak = 0;
    const resolvers: Array<() => void> = [];
    globalThis.fetch = vi.fn().mockImplementation(async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise<void>((r) => resolvers.push(r));
      active--;
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] }),
        { status: 200 }
      );
    });

    const { POST } = await import('@/app/api/summary/route');
    const c3 = new AbortController();

    const p1 = POST(makeRequest({ title: 'B', chunk: '1' }));
    const p2 = POST(makeRequest({ title: 'B', chunk: '2' }));
    const p3 = POST(makeRequest({ title: 'B', chunk: '3' }, c3.signal));

    // Wait until #1 and #2 actually occupy both semaphore slots.
    await vi.waitFor(() => expect(resolvers).toHaveLength(2));
    c3.abort();
    await Promise.resolve();
    resolvers.splice(0).forEach((r) => r());

    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r3.status).toBe(499);
    expect(peak).toBe(2);
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
  });

  it('streams SSE deltas and done event when stream=true', async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"First "}}]}\n\n'));
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"sentence."},"finish_reason":"stop"}]}\n\n'));
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      },
    });
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(body, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      })
    );
    const { POST } = await import('@/app/api/summary/route');

    const res = await POST(makeRequest({ title: 'B', chunk: 'Passage.', stream: true }));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const text = await res.text();
    expect(text).toContain('"delta":"First "');
    expect(text).toContain('"delta":"sentence."');
    expect(text).toContain('"done":true,"text":"First sentence."');
  });

  it('prioritizes high-priority requests ahead of low-priority prefetches in the queue', async () => {
    const order: string[] = [];
    const resolvers: Array<() => void> = [];
    globalThis.fetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body ?? '{}'));
      const label = String(payload.messages?.[1]?.content ?? '');
      order.push(label.includes('LOW') ? 'LOW' : label.includes('HIGH') ? 'HIGH' : 'INIT');
      if (order.length <= 2) {
        await new Promise<void>((r) => resolvers.push(r));
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] }),
        { status: 200 }
      );
    });

    const { POST } = await import('@/app/api/summary/route');
    const p1 = POST(makeRequest({ title: 'B', chunk: 'INIT1' }));
    const p2 = POST(makeRequest({ title: 'B', chunk: 'INIT2' }));
    await vi.waitFor(() => expect(resolvers).toHaveLength(2));

    const pLow = POST(makeRequest({ title: 'B', chunk: 'LOW', priority: 'low' }));
    const pHigh = POST(makeRequest({ title: 'B', chunk: 'HIGH', priority: 'high' }));
    await Promise.resolve();

    resolvers.splice(0).forEach((r) => r());
    await Promise.all([p1, p2, pLow, pHigh]);
    expect(order.slice(2)).toEqual(['HIGH', 'LOW']);
  });

  it('drops aborted queued requests immediately without blocking later turns', async () => {
    const resolvers: Array<() => void> = [];
    const seen: string[] = [];
    globalThis.fetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body ?? '{}'));
      const label = String(payload.messages?.[1]?.content ?? '');
      seen.push(label);
      if (seen.length <= 2) {
        await new Promise<void>((r) => resolvers.push(r));
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] }),
        { status: 200 }
      );
    });

    const { POST } = await import('@/app/api/summary/route');
    const p1 = POST(makeRequest({ title: 'B', chunk: 'SLOT1' }));
    const p2 = POST(makeRequest({ title: 'B', chunk: 'SLOT2' }));
    await vi.waitFor(() => expect(resolvers).toHaveLength(2));

    const ac = new AbortController();
    const pQueuedAborted = POST(makeRequest({ title: 'B', chunk: 'DROP_ME' }, ac.signal));
    await Promise.resolve();
    ac.abort();
    const abortedRes = await pQueuedAborted;
    expect(abortedRes.status).toBe(499);

    const pNext = POST(makeRequest({ title: 'B', chunk: 'NEXT' }));
    resolvers.splice(0).forEach((r) => r());
    const nextRes = await pNext;
    await Promise.all([p1, p2]);
    expect(nextRes.status).toBe(200);
    expect(seen.some((s) => s.includes('DROP_ME'))).toBe(false);
    expect(seen.some((s) => s.includes('NEXT'))).toBe(true);
  });

  it('retries once on upstream 429 and returns 200 when the retry succeeds', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 429, title: 'Too Many Requests' }), {
          status: 429,
          headers: { 'Retry-After': '0.01' },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ choices: [{ message: { content: 'Recovered summary.' }, finish_reason: 'stop' }] }),
          { status: 200 }
        )
      );

    const { POST } = await import('@/app/api/summary/route');
    const res = await POST(makeRequest({ title: 'Jane Eyre', chunk: 'A passage.' }));
    expect(res.status).toBe(200);
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    expect((await res.json()).text).toBe('Recovered summary.');
  });

  it('returns HTTP 429 with a friendly message when rate limit persists after retry', async () => {
    globalThis.fetch = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify({ status: 429, title: 'Too Many Requests' }), {
        status: 429,
        headers: { 'Retry-After': '0.01' },
      })
    );

    const { POST } = await import('@/app/api/summary/route');
    const res = await POST(makeRequest({ title: 'Jane Eyre', chunk: 'A passage.' }));
    expect(res.status).toBe(429);
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    const data = (await res.json()) as { message?: string };
    expect(data.message).toMatch(/rate-limited/i);
  });
});
