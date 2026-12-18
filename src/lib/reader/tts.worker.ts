import { KittenTts } from '@/lib/ai/kittenTts';
import { KittenVoice } from '@/lib/ai/kittenVoices';

// Deduplicate concurrent cold-start calls so the model only loads once.
let enginePromise: Promise<KittenTts> | null = null;
function getEngine(): Promise<KittenTts> {
  if (!enginePromise) {
    enginePromise = KittenTts.load().catch((err) => {
      enginePromise = null;
      throw err;
    });
  }
  return enginePromise;
}

// Session cache: a chunk synthesized once is never synthesized again in this tab.
const cache = new Map<string, Float32Array>();

self.onmessage = async (e: MessageEvent) => {
  const data = e.data as
    | { type: 'warm'; id: number }
    | { type?: 'speak'; id: number; text: string; voice: KittenVoice; speed: number };

  if (data.type === 'warm') {
    try {
      await getEngine();
      self.postMessage({ id: data.id, ok: true, samples: new Float32Array(0) });
    } catch (err) {
      self.postMessage({ id: data.id, ok: false, error: String(err) });
    }
    return;
  }

  const { id, text, voice, speed } = data;
  const key = `${voice}|${speed}|${text}`;
  const hit = cache.get(key);
  if (hit) {
    self.postMessage({ id, ok: true, samples: hit });
    return;
  }
  try {
    const tts = await getEngine();
    const samples = await tts.synthesize(text, { voice, speed });
    cache.set(key, samples);
    self.postMessage({ id, ok: true, samples });
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err) });
  }
};
