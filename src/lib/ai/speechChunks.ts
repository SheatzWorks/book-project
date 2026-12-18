/**
 * Sentence-level chunking shared by every Kitten TTS path (worker, main
 * thread, streaming SSE summaries). Keeping chunk 0 shorter (~120 chars)
 * roughly halves time-to-first-audio while keeping subsequent chunks at ~240
 * chars for smooth prosody.
 */
import { KITTEN_SAMPLE_RATE } from './kittenVoices';

/** Keep each ONNX pass small enough for the tiny model to stay coherent. */
export const CHUNK_CHARS = 240;
/** Shorter opening chunk for faster time-to-first-audio. */
export const FIRST_CHUNK_CHARS = 120;
/** Pause inserted between synthesized chunks, in seconds. */
export const CHUNK_PAUSE = 0.14;
/** Samples trimmed from both ends — the model pads each clip with silence. */
export const EDGE_TRIM = 2000;

const ABBREVIATIONS =
  /\b(?:Mr|Mrs|Ms|Dr|Prof|St|Jr|Sr|vs|etc|No|Vol|Ch|Chap|pp|p|e\.g|i\.e)\.$/i;

function breakLongPiece(piece: string, maxChars: number): string[] {
  const out: string[] = [];
  let rest = piece.trim();
  while (rest.length > maxChars) {
    let cut = rest.lastIndexOf(' ', maxChars);
    if (cut < maxChars * 0.4) cut = maxChars;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/**
 * Splits prose into sentence-ish chunks small enough for one model pass.
 * When `firstChunkChars` is set (and smaller than `chunkChars`), the first
 * emitted chunk targets that smaller budget so playback begins faster.
 */
export function splitForSpeech(
  text: string,
  chunkChars = CHUNK_CHARS,
  options?: { firstChunkChars?: number }
): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];

  const firstMax = Math.min(chunkChars, options?.firstChunkChars ?? chunkChars);
  const sentences =
    normalized.match(/[^.!?…]+[.!?…]+["'”’)\]]*|[^.!?…]+$/g) ?? [normalized];

  const chunks: string[] = [];
  let current = '';
  const limitForCurrent = () => (chunks.length === 0 ? firstMax : chunkChars);

  for (const sentence of sentences) {
    const piece = sentence.trim();
    if (!piece) continue;
    const limit = limitForCurrent();
    if (piece.length > limit) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      const nextLimit = limitForCurrent();
      const parts = breakLongPiece(piece, nextLimit);
      // Emit all but the final fragment so short tails can join the next sentence.
      for (let i = 0; i < parts.length - 1; i++) {
        chunks.push(parts[i]);
      }
      current = parts[parts.length - 1] ?? '';
      continue;
    }
    if (current && current.length + piece.length + 1 > limit) {
      chunks.push(current);
      current = piece;
    } else {
      current = current ? `${current} ${piece}` : piece;
    }
  }

  if (current) chunks.push(current);
  return chunks.filter((chunk) => chunk.length > 0);
}

/**
 * Incrementally extracts complete sentences from a growing LLM text buffer so
 * TTS can begin speaking sentence 1 while sentences 2–4 are still streaming.
 */
export function extractCompleteSentences(
  buffer: string,
  minChars = 30
): { sentences: string[]; remainder: string } {
  const sentences: string[] = [];
  let start = 0;
  const re = /([.!?…]["'”’)\]]*)\s+/g;
  let match: RegExpExecArray | null;

  while ((match = re.exec(buffer)) !== null) {
    const end = match.index + match[1].length;
    const candidate = buffer.slice(start, end).trim();
    if (candidate.length < minChars) continue;
    // Never split inside common abbreviations ("Mr. Bennet") or single initials ("S. Austen").
    if (ABBREVIATIONS.test(candidate) || /\b[A-Z]\.$/.test(candidate)) continue;
    sentences.push(candidate);
    start = re.lastIndex;
  }

  return { sentences, remainder: buffer.slice(start) };
}

export { KITTEN_SAMPLE_RATE };
