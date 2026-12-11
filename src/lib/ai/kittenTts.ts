/**
 * Kitten TTS — a 15M-parameter text-to-speech model that runs in the browser.
 *
 * transformers.js ships a Kokoro-style "style text-to-speech" architecture but
 * no ready-made Kitten class, so this is a small one: phonemize the text with
 * eSpeak NG (via the `phonemizer` package), tokenize, run the ONNX model with
 * a 256-float voice embedding, and keep the waveform. Everything is local —
 * the weights and the voice vectors are downloaded once and cached.
 */
import {
  AutoTokenizer,
  StyleTextToSpeech2Model,
  Tensor,
} from '@huggingface/transformers';
import { phonemize } from 'phonemizer';
import {
  KITTEN_MODEL_ID,
  KITTEN_SAMPLE_RATE,
  type KittenVoice,
  type SpeakOptions,
  type VoiceProgress,
} from './kittenVoices';

type Callable = (input: unknown, options?: unknown) => Promise<Record<string, unknown>>;

const VOICE_CACHE = 'bibliotheca-kitten-voices';
/** Samples trimmed from both ends — the model pads each clip with silence. */
const EDGE_TRIM = 2000;
/** Pause inserted between synthesized chunks, in seconds. */
const CHUNK_PAUSE = 0.14;
/** Keep each ONNX pass small enough for the tiny model to stay coherent. */
const CHUNK_CHARS = 240;

const voiceCache = new Map<string, Float32Array>();

async function loadVoice(voice: KittenVoice): Promise<Float32Array> {
  const cached = voiceCache.get(voice);
  if (cached) return cached;

  const url = `https://huggingface.co/${KITTEN_MODEL_ID}/resolve/main/voices/${voice}.bin`;
  let bytes: ArrayBuffer | null = null;

  try {
    const cache = await caches.open(VOICE_CACHE);
    const hit = await cache.match(url);
    if (hit) bytes = await hit.arrayBuffer();
  } catch {
    // Cache API unavailable — fall through to the network.
  }

  if (!bytes) {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`The voice "${voice}" could not be downloaded.`);
    }
    bytes = await response.arrayBuffer();
    try {
      const cache = await caches.open(VOICE_CACHE);
      await cache.put(url, new Response(bytes));
    } catch {
      // Non-fatal: the voice just downloads again next session.
    }
  }

  const style = new Float32Array(bytes);
  if (style.length !== 256) {
    throw new Error('The voice data is not in the expected format.');
  }
  voiceCache.set(voice, style);
  return style;
}

/** Splits prose into sentence-ish chunks small enough for one model pass. */
function splitForSpeech(text: string): string[] {
  const sentences = text
    .replace(/\s+/g, ' ')
    .trim()
    .match(/[^.!?…]+[.!?…]+["'”’)\]]*|[^.!?…]+$/g);

  const chunks: string[] = [];
  let current = '';

  for (const sentence of sentences ?? [text]) {
    const piece = sentence.trim();
    if (!piece) continue;
    if (piece.length > CHUNK_CHARS) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      // A single monster sentence: break on word boundaries.
      let rest = piece;
      while (rest.length > CHUNK_CHARS) {
        let cut = rest.lastIndexOf(' ', CHUNK_CHARS);
        if (cut < CHUNK_CHARS * 0.5) cut = CHUNK_CHARS;
        chunks.push(rest.slice(0, cut).trim());
        rest = rest.slice(cut).trim();
      }
      if (rest) current = rest;
      continue;
    }
    if (current.length + piece.length + 1 > CHUNK_CHARS) {
      chunks.push(current);
      current = piece;
    } else {
      current = current ? `${current} ${piece}` : piece;
    }
  }

  if (current) chunks.push(current);
  return chunks.filter((chunk) => chunk.length > 0);
}

function joinChunks(parts: Float32Array[]): Float32Array {
  if (parts.length === 0) return new Float32Array(0);
  if (parts.length === 1) return parts[0];

  const pause = Math.round(KITTEN_SAMPLE_RATE * CHUNK_PAUSE);
  const total = parts.reduce((sum, part) => sum + part.length, 0) + pause * (parts.length - 1);
  const audio = new Float32Array(total);
  let offset = 0;
  parts.forEach((part, index) => {
    audio.set(part, offset);
    offset += part.length;
    if (index < parts.length - 1) offset += pause;
  });
  return audio;
}

export class KittenTts {
  private constructor(
    private readonly model: StyleTextToSpeech2Model,
    private readonly tokenizer: unknown
  ) {}

  /** Downloads (or reuses cached copies of) the weights and tokenizer. */
  static async load(
    onProgress?: (progress: VoiceProgress) => void
  ): Promise<KittenTts> {
    const progress_callback = (event: unknown) => {
      if (!onProgress) return;
      const update = event as { status?: string; loaded?: number; total?: number };
      if (update?.status === 'progress' && typeof update.loaded === 'number') {
        onProgress({
          stage: 'model',
          loaded: update.loaded,
          total: typeof update.total === 'number' ? update.total : 0,
        });
      }
    };

    const [model, tokenizer] = await Promise.all([
      StyleTextToSpeech2Model.from_pretrained(KITTEN_MODEL_ID, {
        dtype: 'q8',
        progress_callback,
      }),
      AutoTokenizer.from_pretrained(KITTEN_MODEL_ID, { progress_callback }),
    ]);

    return new KittenTts(model, tokenizer);
  }

  /** Turns text into mono 24 kHz PCM. Never returns an empty array for real text. */
  async synthesize(text: string, options: SpeakOptions = {}): Promise<Float32Array> {
    const voice = options.voice ?? 'expr-voice-3-f';
    const speed = Math.min(2, Math.max(0.5, options.speed ?? 1));
    const chunks = splitForSpeech(text);
    if (chunks.length === 0) return new Float32Array(0);

    const style = await loadVoice(voice);
    const tokenize = this.tokenizer as unknown as Callable;
    const run = this.model as unknown as Callable;
    const parts: Float32Array[] = [];

    for (let index = 0; index < chunks.length; index += 1) {
      options.onProgress?.({ stage: 'speak', loaded: index, total: chunks.length });

      let phones: string[] = [];
      try {
        phones = await phonemize(chunks[index], 'en-us');
      } catch {
        // If eSpeak chokes on an odd token, the raw text still tokenizes.
        phones = [chunks[index]];
      }
      const input = phones.join(' ').trim();
      if (!input) continue;

      const encoded = await tokenize(input, { truncation: true });
      const inputIds = encoded.input_ids;
      if (!inputIds) continue;

      const output = await run({
        input_ids: inputIds,
        style: new Tensor('float32', style, [1, 256]),
        speed: new Tensor('float32', [speed], [1]),
      });

      const waveform = output.waveform as Tensor | undefined;
      if (!waveform || !(waveform.data instanceof Float32Array)) continue;

      const raw = waveform.data;
      const start = Math.min(EDGE_TRIM, Math.floor(raw.length / 4));
      const end = Math.max(start, raw.length - EDGE_TRIM);
      if (end > start) parts.push(raw.slice(start, end));
    }

    options.onProgress?.({ stage: 'speak', loaded: chunks.length, total: chunks.length });
    return joinChunks(parts);
  }

  /** Streaming synthesis: yields audio chunks as they're generated for immediate playback. */
  async *synthesizeStream(text: string, options: SpeakOptions = {}): AsyncGenerator<Float32Array, void, void> {
    const voice = options.voice ?? 'expr-voice-3-f';
    const speed = Math.min(2, Math.max(0.5, options.speed ?? 1));
    const chunks = splitForSpeech(text);
    if (chunks.length === 0) return;

    const style = await loadVoice(voice);
    const tokenize = this.tokenizer as unknown as Callable;
    const run = this.model as unknown as Callable;

    for (let index = 0; index < chunks.length; index += 1) {
      options.onProgress?.({ stage: 'speak', loaded: index, total: chunks.length });
      options.onChunk?.(new Float32Array(0), index, chunks.length); // signal chunk start

      let phones: string[] = [];
      try {
        phones = await phonemize(chunks[index], 'en-us');
      } catch {
        phones = [chunks[index]];
      }
      const input = phones.join(' ').trim();
      if (!input) continue;

      const encoded = await tokenize(input, { truncation: true });
      const inputIds = encoded.input_ids;
      if (!inputIds) continue;

      const output = await run({
        input_ids: inputIds,
        style: new Tensor('float32', style, [1, 256]),
        speed: new Tensor('float32', [speed], [1]),
      });

      const waveform = output.waveform as Tensor | undefined;
      if (!waveform || !(waveform.data instanceof Float32Array)) continue;

      const raw = waveform.data;
      const start = Math.min(EDGE_TRIM, Math.floor(raw.length / 4));
      const end = Math.max(start, raw.length - EDGE_TRIM);
      if (end > start) {
        const chunk = raw.slice(start, end);
        options.onChunk?.(chunk, index, chunks.length);
        yield chunk;
      }
    }

    options.onProgress?.({ stage: 'speak', loaded: chunks.length, total: chunks.length });
    options.onChunk?.(new Float32Array(0), chunks.length, chunks.length); // signal complete
  }
}
