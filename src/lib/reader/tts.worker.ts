import { KittenTts } from '@/lib/ai/kittenTts';
import { KittenVoice } from '@/lib/ai/kittenVoices';

let engine: KittenTts | null = null;
async function get() {
  if (!engine) engine = await KittenTts.load();
  return engine;
}

// Session cache: a page synthesized once is never synthesized again, even
// across reader remounts within the same tab session.
const cache = new Map<string, Float32Array>();

self.onmessage = async (e: MessageEvent) => {
  const { id, text, voice, speed } = e.data as { id: number; text: string; voice: KittenVoice; speed: number };
  const key = `${voice}|${speed}|${text}`;
  const hit = cache.get(key);
  if (hit) {
    self.postMessage({ id, ok: true, samples: hit } as { id: number; ok: boolean; samples: Float32Array });
    return;
  }
  try {
    const tts = await get();
    // KittenTts.synthesize takes (text, options) where options has voice and speed
    const options: Parameters<typeof tts.synthesize>[1] = { voice, speed };
    const samples = await tts.synthesize(text, options);
    cache.set(key, samples);
    self.postMessage({ id, ok: true, samples } as { id: number; ok: boolean; samples: Float32Array });
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err) });
  }
};