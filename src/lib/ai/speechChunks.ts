/**
 * Sentence-level chunking shared by every Kitten TTS path (worker, main
 * thread, client pipeline). The 15M model stays coherent on short passages
 * only, so no single synthesis run ever sees more than ~240 characters.
 */
import { KITTEN_SAMPLE_RATE } from './kittenVoices';

/** Keep each ONNX pass small enough for the tiny model to stay coherent. */
export const CHUNK_CHARS = 240;
/** Pause inserted between synthesized chunks, in seconds. */
export const CHUNK_PAUSE = 0.14;
/** Samples trimmed from both ends — the model pads each clip with silence. */
export const EDGE_TRIM = 2000;

/** Splits prose into sentence-ish chunks small enough for one model pass. */
export function splitForSpeech(text: string, chunkChars = CHUNK_CHARS): string[] {
  const sentences = text
    .replace(/\s+/g, ' ')
    .trim()
    .match(/[^.!?…]+[.!?…]+["'”’)\]]*|[^.!?…]+$/g);

  const chunks: string[] = [];
  let current = '';

  for (const sentence of sentences ?? [text]) {
    const piece = sentence.trim();
    if (!piece) continue;
    if (piece.length > chunkChars) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      // A single monster sentence: break on word boundaries.
      let rest = piece;
      while (rest.length > chunkChars) {
        let cut = rest.lastIndexOf(' ', chunkChars);
        if (cut < chunkChars * 0.5) cut = chunkChars;
        chunks.push(rest.slice(0, cut).trim());
        rest = rest.slice(cut).trim();
      }
      if (rest) current = rest;
      continue;
    }
    if (current.length + piece.length + 1 > chunkChars) {
      chunks.push(current);
      current = piece;
    } else {
      current = current ? `${current} ${piece}` : piece;
    }
  }

  if (current) chunks.push(current);
  return chunks.filter((chunk) => chunk.length > 0);
}

export { KITTEN_SAMPLE_RATE };
