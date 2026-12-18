import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

interface PostedMessage {
  type: 'warm' | 'speak';
  id: number;
  text?: string;
  voice?: string;
  speed?: number;
}

class FakeWorker {
  static instances: FakeWorker[] = [];
  posted: PostedMessage[] = [];
  terminated = false;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;

  constructor() {
    FakeWorker.instances.push(this);
  }
  postMessage(msg: PostedMessage) {
    this.posted.push(msg);
  }
  terminate() {
    this.terminated = true;
  }
  reply(id: number, samples: Float32Array) {
    this.onmessage?.({ data: { id, ok: true, samples } });
  }
  fail(id: number, error: string) {
    this.onmessage?.({ data: { id, ok: false, error } });
  }
}

class FakeBufferSource {
  static instances: FakeBufferSource[] = [];
  buffer: unknown = null;
  playbackRate = { value: 1 };
  onended: (() => void) | null = null;
  started = false;
  stopped = false;
  connect() {}
  start() {
    this.started = true;
    FakeBufferSource.instances.push(this);
  }
  stop() {
    this.stopped = true;
  }
  finish() {
    this.onended?.();
  }
}

class FakeAudioContext {
  static copyToChannelCalls = 0;
  static initialState: 'running' | 'suspended' = 'running';
  static resumeDeferred: { promise: Promise<void>; resolve: () => void } | null = null;
  state: 'running' | 'suspended' = FakeAudioContext.initialState;
  destination = {};
  createBuffer(_ch: number, len: number) {
    return {
      len,
      copyToChannel: () => {
        FakeAudioContext.copyToChannelCalls++;
      },
    };
  }
  createBufferSource() {
    return new FakeBufferSource();
  }
  async resume() {
    if (FakeAudioContext.resumeDeferred) {
      await FakeAudioContext.resumeDeferred.promise;
    }
    this.state = 'running';
  }
  close() {}
}

describe('PageAudio worker pool & progressive playback', () => {
  beforeEach(() => {
    vi.resetModules();
    FakeWorker.instances = [];
    FakeBufferSource.instances = [];
    FakeAudioContext.copyToChannelCalls = 0;
    FakeAudioContext.initialState = 'running';
    FakeAudioContext.resumeDeferred = null;
    // @ts-expect-error test stub
    globalThis.Worker = FakeWorker;
    // @ts-expect-error test stub
    globalThis.AudioContext = FakeAudioContext;
  });

  afterEach(() => {
    // @ts-expect-error test cleanup
    delete globalThis.Worker;
    // @ts-expect-error test cleanup
    delete globalThis.AudioContext;
  });

  it('uses a single warmed worker and starts playing chunk 0 before chunk 1 finishes', async () => {
    const { pageAudio } = await import('@/lib/reader/pageAudio');
    pageAudio.warm();
    expect(FakeWorker.instances).toHaveLength(1);
    const worker = FakeWorker.instances[0];
    expect(worker.posted[0].type).toBe('warm');
    worker.reply(worker.posted[0].id, new Float32Array(0));

    const longText = `${'First sentence is reasonably long here. '.repeat(6)}Second sentence arrives in chunk two right after.`;
    let firstReady = false;
    let ended = false;
    pageAudio.setOnEnded(() => {
      ended = true;
    });

    const playPromise = pageAudio.playText(longText, 'expr-voice-3-f', 1, {
      onFirstChunkReady: () => {
        firstReady = true;
      },
    });

    // Chunk 0 is dispatched while chunk 1 sits queued at high priority.
    expect(worker.posted).toHaveLength(2);
    expect(worker.posted[1].type).toBe('speak');
    worker.reply(worker.posted[1].id, new Float32Array([0.1, 0.2]));

    await vi.waitFor(() => expect(firstReady).toBe(true));
    expect(FakeBufferSource.instances).toHaveLength(1);
    expect(FakeAudioContext.copyToChannelCalls).toBe(1);
    expect(ended).toBe(false);

    // Chunk 1 was automatically dispatched behind chunk 0.
    expect(worker.posted).toHaveLength(3);
    worker.reply(worker.posted[2].id, new Float32Array([0.3, 0.4]));

    // Finish chunk 0 -> chunk 1 plays -> finish chunk 1 -> onEnded fires once.
    FakeBufferSource.instances[0].finish();
    await vi.waitFor(() => expect(FakeBufferSource.instances).toHaveLength(2));
    expect(ended).toBe(false);

    FakeBufferSource.instances[1].finish();
    await playPromise;
    expect(ended).toBe(true);
    pageAudio.dispose();
  });

  it('preempts queued low-priority prefetches when high-priority playback starts', async () => {
    const { pageAudio } = await import('@/lib/reader/pageAudio');
    const p1 = pageAudio.prepare('busy slot', 'v', 1, 'low');
    const pPrefetch = pageAudio.prepare('stale prefetch', 'v', 1, 'low');
    const pActive = pageAudio.prepare('active page', 'v', 1, 'high');

    const worker = FakeWorker.instances[0];
    expect(worker.posted[0].text).toBe('busy slot');
    worker.reply(worker.posted[0].id, new Float32Array([1]));
    await p1;

    // Active high-priority request must run BEFORE stale low-priority prefetch.
    expect(worker.posted[1].text).toBe('active page');
    worker.reply(worker.posted[1].id, new Float32Array([2]));
    await pActive;

    expect(worker.posted[2].text).toBe('stale prefetch');
    worker.reply(worker.posted[2].id, new Float32Array([3]));
    await pPrefetch;
    pageAudio.dispose();
  });

  it('does not play ghost audio if stop() is called during AudioContext.resume()', async () => {
    const { pageAudio } = await import('@/lib/reader/pageAudio');
    let resolveResume!: () => void;
    let resumeStarted!: () => void;
    const resumeStartedPromise = new Promise<void>((r) => {
      resumeStarted = r;
    });
    FakeAudioContext.initialState = 'suspended';
    FakeAudioContext.resumeDeferred = {
      promise: new Promise<void>((r) => {
        resumeStarted();
        resolveResume = r;
      }),
      resolve: () => resolveResume(),
    };

    const playPromise = pageAudio.playText('Hello world.', 'v', 1);
    const worker = FakeWorker.instances[0];
    worker.reply(worker.posted[0].id, new Float32Array([0.5]));
    await resumeStartedPromise;

    pageAudio.stop();
    resolveResume();
    await playPromise;

    expect(FakeBufferSource.instances).toHaveLength(0);
    pageAudio.dispose();
  });

  it('recovers cleanly after a worker crash', async () => {
    const { pageAudio } = await import('@/lib/reader/pageAudio');
    const failing = pageAudio.prepare('boom', 'v', 1, 'high');
    FakeWorker.instances[0].onerror?.();
    await expect(failing).rejects.toThrow(/stopped unexpectedly/i);

    const recovered = pageAudio.prepare('after crash', 'v', 1, 'high');
    expect(FakeWorker.instances).toHaveLength(2);
    const w2 = FakeWorker.instances[1];
    w2.reply(w2.posted[0].id, new Float32Array([42]));
    const samples = await recovered;
    expect(samples[0]).toBe(42);
    pageAudio.dispose();
  });

  it('cancels queued chunks on stop() without unhandled rejections', async () => {
    const { pageAudio } = await import('@/lib/reader/pageAudio');
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);

    const longText = `${'First sentence is reasonably long here. '.repeat(6)}Second sentence arrives in chunk two right after.`;
    const playPromise = pageAudio.playText(longText, 'v', 1);
    const worker = FakeWorker.instances[0];
    expect(worker.posted).toHaveLength(1);

    pageAudio.stop();
    worker.reply(worker.posted[0].id, new Float32Array([0.1]));
    await playPromise;
    await new Promise((r) => setTimeout(r, 10));

    process.off('unhandledRejection', onUnhandled);
    expect(unhandled).toEqual([]);
    pageAudio.dispose();
  });

  it('adjusts active playbackRate immediately when speed changes mid-playback', async () => {
    const { pageAudio } = await import('@/lib/reader/pageAudio');
    pageAudio.setPlaybackSpeed(1);
    const playPromise = pageAudio.playText('Hello speed test.', 'v', 1);
    const worker = FakeWorker.instances[0];
    worker.reply(worker.posted[0].id, new Float32Array([0.2, 0.3]));

    await vi.waitFor(() => expect(FakeBufferSource.instances).toHaveLength(1));
    expect(FakeBufferSource.instances[0].playbackRate.value).toBe(1);

    pageAudio.setPlaybackSpeed(1.5);
    expect(FakeBufferSource.instances[0].playbackRate.value).toBe(1.5);

    FakeBufferSource.instances[0].finish();
    await playPromise;
    pageAudio.dispose();
  });

  it('beginStream speaks sentence 1 immediately before sentence 2 is pushed', async () => {
    const { pageAudio } = await import('@/lib/reader/pageAudio');
    let firstReady = false;
    let ended = false;
    pageAudio.setOnEnded(() => {
      ended = true;
    });

    const stream = pageAudio.beginStream('v', 1, {
      onFirstChunkReady: () => {
        firstReady = true;
      },
    });
    stream.push('First streamed sentence.');
    const worker = FakeWorker.instances[0];
    worker.reply(worker.posted[0].id, new Float32Array([0.1, 0.2]));

    await vi.waitFor(() => expect(firstReady).toBe(true));
    expect(FakeBufferSource.instances).toHaveLength(1);
    expect(ended).toBe(false);

    stream.push('Second streamed sentence arrives late.');
    stream.finish();
    worker.reply(worker.posted[1].id, new Float32Array([0.3, 0.4]));

    FakeBufferSource.instances[0].finish();
    await vi.waitFor(() => expect(FakeBufferSource.instances).toHaveLength(2));
    expect(ended).toBe(false);

    FakeBufferSource.instances[1].finish();
    await stream.done;
    expect(ended).toBe(true);
    pageAudio.dispose();
  });
});
