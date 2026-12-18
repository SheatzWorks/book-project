import { describe, it, expect } from 'vitest';
import {
  extractCompleteSentences,
  splitForSpeech,
  FIRST_CHUNK_CHARS,
} from '@/lib/ai/speechChunks';

describe('speechChunks', () => {
  it('splits the first chunk shorter for faster time-to-first-audio', () => {
    const text =
      'First sentence opens the scene with crisp pacing and clarity for the listener. ' +
      'Second sentence continues with more detail about the room and the weather outside today. ' +
      'Third sentence adds even more context so we definitely span multiple synthesis chunks.';
    const chunks = splitForSpeech(text, 240, { firstChunkChars: FIRST_CHUNK_CHARS });
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks[0].length).toBeLessThanOrEqual(FIRST_CHUNK_CHARS);
    expect(chunks.join(' ')).toContain('Third sentence');
  });

  it('extracts complete sentences without splitting abbreviations or initials', () => {
    const buf =
      'Mr. Bennet spoke with Mrs. Bennet at length about the estate. George S. Saintsbury wrote the preface. Still streaming ';
    const { sentences, remainder } = extractCompleteSentences(buf);
    expect(sentences).toEqual([
      'Mr. Bennet spoke with Mrs. Bennet at length about the estate.',
      'George S. Saintsbury wrote the preface.',
    ]);
    expect(remainder).toBe('Still streaming ');
  });

  it('holds short opening fragments until at least 30 chars complete', () => {
    const buf = 'Hi there. Now this sentence is definitely long enough to speak smoothly. Next ';
    const { sentences, remainder } = extractCompleteSentences(buf);
    expect(sentences).toEqual([
      'Hi there. Now this sentence is definitely long enough to speak smoothly.',
    ]);
    expect(remainder).toBe('Next ');
  });
});
