/**
 * Module worker that owns the Kitten TTS model.
 *
 * Synthesizing a paragraph blocks for a second or two on the CPU, and the
 * first run also downloads ~24 MB of weights. Doing that on the main thread
 * would freeze the reader, so it happens here. The client
 * (`kittenClient.ts`) falls back to the main thread if the browser refuses to
 * start a module worker (e.g. a strict dev-server policy).
 */
import { KittenTts } from './kittenTts';
import { KITTEN_SAMPLE_RATE, type KittenVoice } from './kittenVoices';

interface SpeakMessage {
  type: 'speak';
  id: number;
  text: string;
  voice?: KittenVoice;
  speed?: number;
}

interface LoadMessage {
  type: 'load';
  id: number;
}

type IncomingMessage = SpeakMessage | LoadMessage;

const scope = self as unknown as {
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
  onmessage: ((event: MessageEvent<IncomingMessage>) => void) | null;
};

let enginePromise: Promise<KittenTts> | null = null;

function engine(): Promise<KittenTts> {
  if (!enginePromise) {
    enginePromise = KittenTts.load((progress) => {
      scope.postMessage({ type: 'progress', ...progress });
    }).catch((error: unknown) => {
      enginePromise = null;
      throw error;
    });
  }
  return enginePromise;
}

scope.onmessage = (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'load') {
    engine()
      .then(() => scope.postMessage({ id: data.id, ready: true }))
      .catch((error: unknown) =>
        scope.postMessage({
          id: data.id,
          error: error instanceof Error ? error.message : String(error),
        })
      );
    return;
  }

  if (data.type === 'speak') {
    engine()
      .then((tts) =>
        tts.synthesize(String(data.text ?? ''), {
          voice: data.voice,
          speed: data.speed,
          onProgress: (progress) => {
            scope.postMessage({ type: 'progress', ...progress });
          },
        })
      )
      .then((audio) => {
        scope.postMessage(
          { id: data.id, audio, sampleRate: KITTEN_SAMPLE_RATE },
          [audio.buffer]
        );
      })
      .catch((error: unknown) => {
        scope.postMessage({
          id: data.id,
          error: error instanceof Error ? error.message : String(error),
        });
      });
  }
};
