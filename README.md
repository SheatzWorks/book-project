# Bibliotheca 3D

An offline-first digital library with a real-time 3D reading room, on-device AI summaries, and local TTS.

## Stack

Next.js (App Router) · React · React Three Fiber/three · GSAP · Tailwind v4 · wllama (llama.cpp wasm) · transformers.js (KittenTTS).

## Data & models

- Texts: Project Gutenberg (public domain). Metadata/covers: Open Library. Catalog: Gutendex snapshot.
- Summarizer: Falconsai T5-small (39 MB, default). Switch `ACTIVE_MODEL` in `src/lib/ai/summarizerCore.ts` to `'smollm2'` for SmolLM2-135M (105 MB). Extractive fallback needs no download.
- TTS: KittenTTS nano (ONNX, ~24 MB), English.

## Privacy

Inference, your shelf, and reading positions stay on-device (IndexedDB/localStorage). Search queries go to Open Library; full texts are fetched from Gutenberg via `/api/gutenberg`. No analytics.

## Develop

```
npm install
npm run dev
npm run build
npm test
npm run lint
```

Eval (dev only): `/eval`

## License & attribution

MIT — see LICENSE. Data/model credits — see ATTRIBUTIONS.md.