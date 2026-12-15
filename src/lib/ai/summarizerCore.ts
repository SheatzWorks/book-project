/**
 * On-device book summarizer. Two interchangeable models run via wllama:
 *  - "t5"      Falconsai/text_summarization (T5-small, 60M, Q4_0 ~39 MB). Default.
 *  - "smollm2" SmolLM2-135M-Instruct (Q4_K_M ~105 MB). More fluent; chat-prompted.
 * Switch ACTIVE_MODEL to A/B — no other change needed. Both work offline after the
 * one-time download. extractiveSummary() is a zero-download faithful fallback.
 */
import { Wllama } from '@wllama/wllama/esm/index.js';

export type SummarizerModelId = 't5' | 'smollm2';

interface SummarizerModel {
  id: SummarizerModelId;
  label: string;
  size: string;
  url: string;
  kind: 'encoder-decoder' | 'chat';
}

const MODELS: Record<SummarizerModelId, SummarizerModel> = {
  t5: {
    id: 't5',
    label: 'Falconsai T5',
    size: '39 MB',
    url: 'https://huggingface.co/fernandoruiz/text_summarization-Q4_0-GGUF/resolve/main/text_summarization-q4_0.gguf',
    kind: 'encoder-decoder',
  },
  smollm2: {
    id: 'smollm2',
    label: 'SmolLM2 135M',
    size: '105 MB',
    url: 'https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF/resolve/main/SmolLM2-135M-Instruct-Q4_K_M.gguf',
    kind: 'chat',
  },
};

/** Choose the active model here. Default keeps the small 39 MB download. */
export const ACTIVE_MODEL: SummarizerModelId = 't5';
const MODEL = MODELS[ACTIVE_MODEL];

export const SUMMARIZER_LABEL = MODEL.label;
export const SUMMARIZER_SIZE = MODEL.size;

const WASM_PATH = '/wllama/wllama.wasm';

export type SummarizerStage = 'download' | 'writing';

export interface SummarizerProgress {
  stage: SummarizerStage;
  loaded: number;
  total: number;
}

export interface SummarizerProgressEvent {
  type: 'passage' | 'complete' | 'fold';
  index: number;
  total: number;
  text: string;
  cumulativeText: string;
}

export interface SummaryRequest {
  title: string;
  author?: string;
  excerpt: string;
}

const PASSAGE_CHARS = 1100;
const PASSAGE_CEILING = 1400;
const MAX_PASSAGES = 24; // safety ceiling only; the sampler already bounds the excerpt

function splitPassages(text: string, limit: number): string[] {
  const sentences = text.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 0);
  const chunks: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    if (current && current.length + 1 + sentence.length > limit) {
      chunks.push(current);
      current = '';
    }
    current = current ? `${current} ${sentence}` : sentence;
  }
  if (current) chunks.push(current);
  const out: string[] = [];
  for (const chunk of chunks) {
    if (chunk.length <= PASSAGE_CEILING) {
      out.push(chunk);
      continue;
    }
    let rest = chunk;
    while (rest.length > PASSAGE_CEILING) {
      const space = rest.lastIndexOf(' ', limit);
      const cut = space > limit * 0.5 ? space : limit;
      out.push(rest.slice(0, cut));
      rest = rest.slice(cut).trim();
    }
    if (rest) out.push(rest);
  }
  return out;
}

function tidy(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim();
}

function dedupeSentences(text: string): string {
  const sentences = text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  const kept: string[] = [];
  const seen = new Set<string>();
  for (const sentence of sentences) {
    const key = sentence.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
    if (!key || seen.has(key)) continue;
    if (kept.some((other) => other.toLowerCase().includes(key))) continue;
    seen.add(key);
    kept.push(sentence);
  }
  return kept.join(' ');
}

/** Zero-model fallback: verbatim lead + evenly-spaced sentences. Faithful, instant. */
export function extractiveSummary(text: string, maxSentences = 6): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  const sentences = clean.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 20);
  if (sentences.length <= maxSentences) return sentences.join(' ');
  const picked = [sentences[0]];
  const step = (sentences.length - 1) / (maxSentences - 1);
  for (let i = 1; i < maxSentences; i++) picked.push(sentences[Math.round(i * step)]);
  return dedupeSentences(picked.join(' '));
}

const CHAT_SYSTEM =
  'You are a precise summarizer. Write a faithful, concise summary of the given passage in plain prose. ' +
  'Do not invent details, names, or events that are not in the text.';

export class BookSummarizer {
  private constructor(private readonly wllama: Wllama, private readonly model: SummarizerModel) {}

  static async load(
    onProgress?: (p: SummarizerProgress) => void,
    modelId: SummarizerModelId = ACTIVE_MODEL
  ): Promise<BookSummarizer> {
    const model = MODELS[modelId];
    const wllama = new Wllama({ 'single-thread/wllama.wasm': WASM_PATH });
    await wllama.loadModelFromUrl(model.url, {
      n_ctx: 1024,
      useCache: true,
      progressCallback: ({ loaded, total }) => onProgress?.({ stage: 'download', loaded, total }),
    });
    return new BookSummarizer(wllama, model);
  }

  get architecture(): string {
    return this.wllama.isEncoderDecoderArchitecture() ? 'encoder-decoder' : 'decoder-only';
  }

  private async generate(passage: string, maxNewTokens: number, signal?: AbortSignal): Promise<string> {
    if (this.model.kind === 'encoder-decoder') {
      const output = await this.wllama.createCompletion(`summarize: ${passage}`, {
        nPredict: maxNewTokens,
        sampling: { temp: 0, penalty_repeat: 1.2, penalty_last_n: 256 },
        abortSignal: signal,
      });
      return dedupeSentences(tidy(output));
    }
    const prompt =
      `</s>\n<|system|>\n${CHAT_SYSTEM}\n</s>\n` +
      `</s>\n<|user|>\nSummarize this passage in 2-3 sentences, faithfully:\n\n${passage}\n</s>\n` +
      `</s>\n<|assistant|>\n`;
    const output = await this.wllama.createCompletion(prompt, {
      nPredict: maxNewTokens,
      sampling: { temp: 0.2, top_p: 0.9, penalty_repeat: 1.1 },
      abortSignal: signal,
    });
    const trimmed = output.split('</s>')[0].split('<|endoftext|>')[0];
    return dedupeSentences(tidy(trimmed));
  }

  /**
   * Streams a summary, yielding progress proportional to passages processed.
   * The yielded text is the growing summary so the panel can render live.
   */
  async *summarizeProportional(
    request: SummaryRequest,
    signal?: AbortSignal
  ): AsyncGenerator<{ done: number; total: number; text: string }> {
    const excerpt = request.excerpt.replace(/\s+/g, ' ').trim();
    if (!excerpt) throw new Error('There is nothing to summarize yet.');
    let passages = splitPassages(excerpt, PASSAGE_CHARS);
    if (passages.length > MAX_PASSAGES) passages = passages.slice(0, MAX_PASSAGES);
    const partials: string[] = [];
    for (let i = 0; i < passages.length; i++) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const piece = await this.generate(passages[i], 72, signal);
      if (piece) partials.push(piece);
      yield { done: i + 1, total: passages.length, text: dedupeSentences(partials.join(' ')) };
    }
    if (partials.length > 1) {
      const notes = dedupeSentences(partials.join(' '));
      const folded = notes.length <= PASSAGE_CEILING
        ? await this.generate(notes, 110, signal)
        : notes;
      yield { done: passages.length, total: passages.length, text: folded || notes };
    }
  }

  async summarize(request: SummaryRequest, onProgress?: (p: SummarizerProgress) => void, signal?: AbortSignal): Promise<string> {
    const excerpt = request.excerpt.replace(/\s+/g, ' ').trim();
    if (!excerpt) throw new Error('There is nothing to summarize yet.');
    let passages = splitPassages(excerpt, PASSAGE_CHARS);
    if (passages.length > MAX_PASSAGES) {
      console.warn(`Summarizer: ${passages.length} passages exceed ceiling ${MAX_PASSAGES}; truncating.`);
      passages = passages.slice(0, MAX_PASSAGES);
    }
    const partials: string[] = [];
    for (let i = 0; i < passages.length; i++) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      onProgress?.({ stage: 'writing', loaded: i, total: passages.length + 1 });
      const summary = await this.generate(passages[i], 72, signal);
      if (summary) partials.push(summary);
    }
    if (partials.length === 0) return '';
    onProgress?.({ stage: 'writing', loaded: passages.length, total: passages.length + 1 });
    const notes = dedupeSentences(partials.join(' '));
    if (partials.length === 1) return notes;
    if (notes.length <= PASSAGE_CEILING) {
      const folded = await this.generate(notes, 110, signal);
      return folded || notes;
    }
    const halves = splitPassages(notes, PASSAGE_CHARS);
    const folded: string[] = [];
    for (const half of halves) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const text = await this.generate(half, 72, signal);
      if (text) folded.push(text);
    }
    return dedupeSentences(folded.join(' ')) || notes;
  }

  async *summarizeStream(
    request: SummaryRequest,
    onProgress?: (p: SummarizerProgress) => void,
    onPartial?: (event: SummarizerProgressEvent) => void,
    signal?: AbortSignal
  ): AsyncGenerator<string, string, void> {
    const excerpt = request.excerpt.replace(/\s+/g, ' ').trim();
    if (!excerpt) throw new Error('There is nothing to summarize yet.');
    let passages = splitPassages(excerpt, PASSAGE_CHARS);
    if (passages.length > MAX_PASSAGES) {
      console.warn(`Summarizer: ${passages.length} passages exceed ceiling ${MAX_PASSAGES}; truncating.`);
      passages = passages.slice(0, MAX_PASSAGES);
    }
    const partials: string[] = [];
    let cumulative = '';
    
    for (let i = 0; i < passages.length; i++) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      onProgress?.({ stage: 'writing', loaded: i, total: passages.length + 1 });
      const summary = await this.generate(passages[i], 72, signal);
      if (summary) {
        partials.push(summary);
        cumulative = dedupeSentences(partials.join(' '));
        onPartial?.({
          type: 'passage',
          index: i,
          total: passages.length,
          text: summary,
          cumulativeText: cumulative,
        });
        yield cumulative;
      }
    }
    if (partials.length === 0) return '';
    onProgress?.({ stage: 'writing', loaded: passages.length, total: passages.length + 1 });
    
    const notes = dedupeSentences(partials.join(' '));
    if (partials.length === 1) return notes;
    if (notes.length <= PASSAGE_CEILING) {
      const folded = await this.generate(notes, 110, signal);
      if (folded) {
        onPartial?.({
          type: 'fold',
          index: passages.length,
          total: passages.length,
          text: folded,
          cumulativeText: folded,
        });
        yield folded;
      }
      return folded || notes;
    }
    const halves = splitPassages(notes, PASSAGE_CHARS);
    const folded: string[] = [];
    for (const half of halves) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const text = await this.generate(half, 72, signal);
      if (text) folded.push(text);
    }
    const final = dedupeSentences(folded.join(' ')) || notes;
    onPartial?.({
      type: 'complete',
      index: passages.length,
      total: passages.length,
      text: final,
      cumulativeText: final,
    });
    return final;
  }
}