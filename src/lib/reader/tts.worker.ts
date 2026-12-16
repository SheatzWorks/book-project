import { KittenTts } from '@/lib/ai/kittenTts';
import { KittenVoice } from '@/lib/ai/kittenVoices';

let engine: KittenTts | null = null;
async function get() {
  if (!engine) engine = await KittenTts.load();
  return engine;
}

self.onmessage = async (e: MessageEvent) => {
  const { id, text, voice, speed } = e.data as { id: number; text: string; voice: KittenVoice; speed: number };
  try {
    const tts = await get();
    // KittenTts.synthesize takes (text, options) where options has voice and speed
    const options: Parameters<typeof tts.synthesize>[1] = { voice, speed };
    const samples = await tts.synthesize(text, options);
    self.postMessage({ id, ok: true, samples } as { id: number; ok: boolean; samples: Float32Array });
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err) });
  }
};
