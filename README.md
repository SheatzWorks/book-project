# Bibliotheca 3D

A digital library with a real-time 3D reading room, NVIDIA NIM-powered summaries, and on-device KittenTTS narration.

## Stack

Next.js 16 (App Router, Turbopack) · React 19 · React Three Fiber / Three.js · GSAP · Tailwind CSS v4 · NVIDIA NIM API (server-side proxy) · transformers.js (KittenTTS).

## Data & models

- Texts: Project Gutenberg (public domain). Metadata/covers: Open Library. Catalog: Gutendex snapshot (`src/data/gutenberg-canon.json`, 1,646 volumes).
- Summarizer: NVIDIA NIM (`nvidia/nemotron-3.5-lightning-30b-a3b`) proxied through `/api/summary`. Copy `.env.example` to `.env.local` and set `NVIDIA_NIM_API_KEY` (server-only, never exposed to the browser).
- TTS: KittenTTS nano (ONNX, ~24 MB), English, synthesized locally in browser workers via `@huggingface/transformers` + `phonemizer`.

## Privacy

TTS inference, your shelf, bookmarks, and reading positions stay on-device (IndexedDB/localStorage). Search queries go to Open Library via `/api/books`; full texts and covers are fetched from Gutenberg via `/api/gutenberg` and `/api/cover`; summary requests go through `/api/summary` to NVIDIA NIM. No analytics.

## Develop

```
npm install
npm run dev
npm run build
npm test
npm run lint
```

## License & attribution

MIT — see LICENSE. Data/model credits — see ATTRIBUTIONS.md.