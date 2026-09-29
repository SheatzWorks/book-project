# PRD: Bibliotheca 3D - Universal Archive & Reading Experience

## Overview
Bibliotheca 3D is an immersive 3D digital book archive and reader built with Next.js, React Three Fiber, Three.js, and Open Library REST APIs. This document defines the roadmap of tasks for autonomous execution via the Ralph Loop.

---

## Task 1: Baseline Architecture & Backpressure Verification
Verify that the workspace compiles cleanly, dependencies are synchronized, and the primary backpressure commands pass with zero errors.
- Run `npx tsc --noEmit` to ensure TypeScript types are clean.
- Verify Turbopack build succeeds with `npm run build`.
- Document baseline operational learnings in `AGENTS.md`.

## Task 2: 3D Physical Book Binding & Texture Enhancements
Enhance procedural cloth, spine rounding, and foil stamping materials across the 3D book canvas.
- Ensure procedural textures in `src/components/books/textures.ts` generate smooth normal and roughness maps.
- Verify cylinder spine geometry scales accurately with book page count (`spineWidth`).
- Validate responsive rendering across mobile and desktop viewports.

## Task 3: Open Library Multi-Genre Pagination & Infinite Scroll
Scale the catalog from dozens of curated volumes to thousands of real books.
- Support pagination parameters (`page`, `offset`, `limit`) in `/api/books` and `src/lib/openLibrary.ts`.
- Expand genre filter tabs to cover 10+ genres (Sci-Fi, Classics, Philosophy, Mystery, Fantasy, History, Psychology, Adventure).
- Verify graceful fallback to curated archive when network requests time out.

## Task 4: Book Purchase & Personal Bookshelf Persistence
Enable users to acquire real books in multiple editions (Collector Clothbound, Hardcover, Paperback, Digital).
- Implement `BookPurchaseModal` with direct Bookshop.org and Amazon acquisition links.
- Implement `PersonalBookshelfDrawer` syncing acquired volumes directly to `localStorage`.
- Provide instant "Read in 3D" and "Read PDF" buttons for every book in the user's personal library.

## Task 5: Interactive Page Flip Acoustics & Synthesized Audio
Calibrate procedural Web Audio sound synthesis for realistic paper turning friction.
- Verify envelope sweeps and bandpass noise filters in `src/components/books/sound.ts`.
- Ensure audio plays smoothly without blocking the main rendering thread.
- Handle browser autoplay policies gracefully.
