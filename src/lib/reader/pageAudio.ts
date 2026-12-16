'use client';

/**
 * Page-level audio pipeline for the standalone reader.
 *
 * One reading page (~550 characters) is synthesized as a handful of
 * sentence-level chunks, joined with a short pause, and cached as a single
 * Float32Array so replaying a page — or resuming mid-page — is instant. While
 * the current page plays, the NEXT page is synthesized in parallel
 * (`prefetchPage`), so auto-advance never waits on the model.
 */

import { getKittenVoice } from '@/lib/ai/kittenClient';
import { CHUNK_PAUSE, splitForSpeech } from '@/lib/ai/speechChunks';
import { KITTEN_SAMPLE_RATE, type KittenVoice, type SpeakOptions } from '@/lib/ai/kittenVoices';

export interface PageAudio {
  audio: Float32Array;
  sampleRate: number;
}

/** Keep a dozen pages of samples resident (~24 kHz float32 ≈ 3 MB/page). */
const MAX_CACHED_PAGES = 12;

export class PageAudioEngine {
  private cache = new Map<number, PageAudio>();
  private inflight = new Map<number, Promise<PageAudio>>();
  private voice: KittenVoice;
  private speed: number;
  // Bumped whenever the voice options change: jobs from an older generation
  // are no longer cached (they were synthesized at the old speed/voice).
  private generation = 0;

  constructor(voice: KittenVoice, speed: number) {
    this.voice = voice;
    this.speed = speed;
  }

  /** Changing the voice or pace invalidates every cached page. */
  setVoiceOptions(voice: KittenVoice, speed: number): void {
    if (voice === this.voice && speed === this.speed) return;
    this.voice = voice;
    this.speed = speed;
    this.generation += 1;
    this.cache.clear();
  }

  clear(): void {
    this.cache.clear();
  }

  /**
   * Synthesizes (or returns the cached audio for) one page. Chunks run
   * sequentially — the tiny on-device model stays coherent only on short
   * passages — and are joined into one continuous buffer.
   */
  synthesizePage(pageIndex: number, text: string): Promise<PageAudio> {
    const trimmed = text.trim();
    const cached = this.cache.get(pageIndex);
    if (cached) return Promise.resolve(cached);
    const pending = this.inflight.get(pageIndex);
    if (pending) return pending;
    if (!trimmed) {
      const empty: PageAudio = { audio: new Float32Array(0), sampleRate: KITTEN_SAMPLE_RATE };
      return Promise.resolve(empty);
    }

    const generation = this.generation;
    const job = this.run(trimmed)
      .then((audio) => {
        const pageAudio: PageAudio = { audio, sampleRate: KITTEN_SAMPLE_RATE };
        if (generation === this.generation) {
          if (this.cache.size >= MAX_CACHED_PAGES) {
            const oldest = this.cache.keys().next().value;
            if (oldest !== undefined) this.cache.delete(oldest);
          }
          this.cache.set(pageIndex, pageAudio);
        }
        this.inflight.delete(pageIndex);
        return pageAudio;
      })
      .catch((error: unknown) => {
        this.inflight.delete(pageIndex);
        throw error;
      });

    this.inflight.set(pageIndex, job);
    return job;
  }

  /** Fire-and-forget synthesis for the next page while the current one plays. */
  prefetchPage(pageIndex: number, text: string): void {
    void this.synthesizePage(pageIndex, text).catch(() => undefined);
  }

  isCached(pageIndex: number): boolean {
    return this.cache.has(pageIndex);
  }

  private async run(text: string): Promise<Float32Array> {
    const client = getKittenVoice();
    const chunks = splitForSpeech(text);
    if (chunks.length === 0) return new Float32Array(0);

    const options: SpeakOptions = { voice: this.voice, speed: this.speed };
    const parts: Float32Array[] = [];
    for (const chunk of chunks) {
      const clip = await client.synthesizeOnly(chunk, options);
      if (clip.audio.length > 0) parts.push(clip.audio);
    }
    if (parts.length === 0) return new Float32Array(0);

    // Join with a short breath between chunks — no trailing pause.
    const pause = Math.floor(CHUNK_PAUSE * KITTEN_SAMPLE_RATE);
    let total = 0;
    for (const part of parts) total += part.length + pause;
    total -= pause;

    const out = new Float32Array(Math.max(1, total));
    let at = 0;
    for (const part of parts) {
      out.set(part, at);
      at += part.length + pause;
    }
    return out;
  }
}
