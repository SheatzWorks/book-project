/**
 * On-device book summarizer — Falconsai/text_summarization, a T5-small
 * fine-tuned for summarization, quantized to Q4_0 GGUF (~39 MB) and run in the
 * browser by llama.cpp through wllama.
 *
 * The model is a *generative* summarizer: it writes its own sentences, unlike
 * the function-calling extractor this replaced. Its context window is 512
 * tokens, so a book excerpt is summarized map-reduce style — each passage gets
 * a short summary, then the passage summaries are folded into one paragraph.
 *
 * Everything stays on the device: the weights download once from Hugging Face,
 * are cached by the browser, and are reused offline afterwards.
 */
import { Wllama } from '@wllama/wllama/esm/index.js';

/** GGUF Q4_0 conversion of Falconsai/text_summarization (60.5M params, Apache-2.0). */
export const SUMMARIZER_MODEL = 'Falconsai/text_summarization · Q4_0';

/** Short name shown in the reader UI. */
export const SUMMARIZER_LABEL = 'Falconsai T5';

/** Approximate download size, shown before the first run. */
export const SUMMARIZER_SIZE = '39 MB';

const MODEL_URL =
  'https://huggingface.co/fernandoruiz/text_summarization-Q4_0-GGUF/resolve/main/text_summarization-q4_0.gguf';

/** Served from `public/`, matching the installed wllama runtime. */
const WASM_PATH = '/wllama/wllama.wasm';

export type SummarizerStage = 'download' | 'writing';

export interface SummarizerProgress {
  stage: SummarizerStage;
  /** Bytes received (download stage) or passages finished (writing stage). */
  loaded: number;
  /** Total bytes (download stage) or total passages (writing stage). */
  total: number;
}

export interface SummaryRequest {
  title: string;
  author?: string;
  excerpt: string;
}

/**
 * T5 was trained on ~512 tokens; at roughly four characters per token that is
 * about 2000 characters, and the passage + prompt must fit together.
 */
const PASSAGE_CHARS = 1100;
/** Longest input we hand to the model for one call. */
const PASSAGE_CEILING = 1400;
/** Refuse to grind forever on absurd inputs. */
const MAX_PASSAGES = 8;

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

  // Guard against one sentence longer than the window.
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
  return text
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:!?])/g, '$1')
    .trim();
}

/**
 * Small models loop: the same sentence can come back twice, and a fold can
 * repeat a line already present. Keep the first occurrence and drop lines that
 * merely restate a longer one.
 */
function dedupeSentences(text: string): string {
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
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

export class BookSummarizer {
  private constructor(private readonly wllama: Wllama) {}

  static async load(
    onProgress?: (progress: SummarizerProgress) => void
  ): Promise<BookSummarizer> {
    const wllama = new Wllama({
      'single-thread/wllama.wasm': WASM_PATH,
    });

    await wllama.loadModelFromUrl(MODEL_URL, {
      n_ctx: 1024,
      useCache: true,
      progressCallback: ({ loaded, total }) => {
        onProgress?.({ stage: 'download', loaded, total });
      },
    });

    return new BookSummarizer(wllama);
  }

  /** True when the runtime understood the file as T5 (encoder + decoder). */
  get architecture(): string {
    return this.wllama.isEncoderDecoderArchitecture() ? 'encoder-decoder' : 'decoder-only';
  }

  private async generate(prompt: string, maxNewTokens: number): Promise<string> {
    // Greedy decoding: a summarizer should be predictable, not creative. The
    // repeat penalty stops a 60M model from looping on one sentence.
    const output = await this.wllama.createCompletion(prompt, {
      nPredict: maxNewTokens,
      sampling: { temp: 0, penalty_repeat: 1.2, penalty_last_n: 256 },
    });
    return dedupeSentences(tidy(output));
  }

  /**
   * Summarizes the excerpt: one short summary per passage, then a final fold
   * that keeps the whole thing to a readable paragraph.
   */
  async summarize(
    request: SummaryRequest,
    onProgress?: (progress: SummarizerProgress) => void
  ): Promise<string> {
    const excerpt = request.excerpt.replace(/\s+/g, ' ').trim();
    if (!excerpt) throw new Error('There is nothing to summarize yet.');

    const passages = splitPassages(excerpt, PASSAGE_CHARS).slice(0, MAX_PASSAGES);
    const partials: string[] = [];

    for (let i = 0; i < passages.length; i++) {
      onProgress?.({ stage: 'writing', loaded: i, total: passages.length + 1 });
      const summary = await this.generate(`summarize: ${passages[i]}`, 72);
      if (summary) partials.push(summary);
    }
    if (partials.length === 0) return '';

    onProgress?.({ stage: 'writing', loaded: passages.length, total: passages.length + 1 });

    const notes = dedupeSentences(partials.join(' '));

    // One passage is already a summary; re-summarizing it usually only loses
    // detail. Fold only when there is more than one.
    if (partials.length === 1) return notes;

    if (notes.length <= PASSAGE_CEILING) {
      const folded = await this.generate(`summarize: ${notes}`, 110);
      return folded || notes;
    }

    const halves = splitPassages(notes, PASSAGE_CHARS);
    const folded: string[] = [];
    for (const half of halves) {
      const text = await this.generate(`summarize: ${half}`, 72);
      if (text) folded.push(text);
    }
    return dedupeSentences(folded.join(' ')) || notes;
  }

  dispose(): void {
    this.wllama.exit();
  }
}
