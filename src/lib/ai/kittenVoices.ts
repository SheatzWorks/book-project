/**
 * Tiny, dependency-free facts about the Kitten voice model.
 *
 * Kept separate from `kittenTts.ts` so UI code can import the voice list and
 * types without pulling the ONNX runtime into the main bundle.
 */

export const KITTEN_MODEL_ID = 'onnx-community/kitten-tts-nano-0.1-ONNX';
export const KITTEN_SAMPLE_RATE = 24_000;

export const KITTEN_VOICES = [
  { id: 'expr-voice-3-f', label: 'Voice 3 · Female' },
  { id: 'expr-voice-3-m', label: 'Voice 3 · Male' },
  { id: 'expr-voice-4-f', label: 'Voice 4 · Female' },
  { id: 'expr-voice-4-m', label: 'Voice 4 · Male' },
  { id: 'expr-voice-5-f', label: 'Voice 5 · Female' },
  { id: 'expr-voice-5-m', label: 'Voice 5 · Male' },
] as const;

export type KittenVoice = (typeof KITTEN_VOICES)[number]['id'];

export interface VoiceProgress {
  stage: 'model' | 'speak';
  /** Bytes loaded (model) or chunks completed (speak). */
  loaded: number;
  /** Total bytes (model) or chunks total (speak). */
  total: number;
}

export interface SpeakOptions {
  voice?: KittenVoice;
  /** 0.5 (slow) – 2 (fast); 1 is the model's natural pace. */
  speed?: number;
  onProgress?: (progress: VoiceProgress) => void;
  /** Called when each audio chunk is ready for immediate playback. */
  onChunk?: (chunk: Float32Array, index: number, total: number) => void;
  /** Fires once synthesis is finished and audio starts. */
  onPlaybackStart?: () => void;
}

export interface SpokenClip {
  audio: Float32Array;
  sampleRate: number;
}
