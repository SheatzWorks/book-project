import { KittenTts } from '@/lib/ai/kittenTts';

let engine: KittenTts | null = null;
async function get() {
  if (!engine) engine = await KittenTts.load();
  return engine;
}

self.onmessage = async (e: MessageEvent) => {
  const { id, text, voice, speed } = e.data as { id: number; text: string; voice: string; speed: number };
  try {
    const tts = await get();
    const samples = await tts.synthesize(text, voice, speed);
    (self as unknown as Worker).postMessage({ id, ok: true, samples: samples as any }, [samples.buffer]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, ok: false, error: String(err) });
  }
};
