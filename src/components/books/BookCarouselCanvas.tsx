'use client';

import React, { useRef, useEffect, useMemo } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { BookItem, CarouselVariant } from '@/types/book';
import { Book3D } from './Book3D';
import {
  OpenBook3D,
  readingCameraPlacement,
  SINGLE_PAGE_MAX_WIDTH,
} from './OpenBook3D';
import { useOnScreen } from '@/lib/ui-hooks';
import { preloadCoverTexture } from './textures';

interface BookCarouselCanvasProps {
  books: BookItem[];
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
  onBookSelect?: (book: BookItem) => void;
  readingBook?: BookItem | null;
  onCloseReadingBook?: () => void;
  soundEnabled?: boolean;
  variant?: CarouselVariant;
  depthPerspective?: number;
  tiltSensitivity?: number;
  autoRotate?: boolean;
  cameraFov?: number;
  enableKeyboardNav?: boolean;
  onSpreadChange?: (spreadIndex: number, totalSpreads: number) => void;
  /** Reports whether the stage is narrow enough to read one page at a time. */
  onReadingFocusChange?: (singlePage: boolean) => void;
  /** HUD spread navigation — nonce distinguishes repeated clicks on the same direction. */
  spreadNav?: { dir: number; nonce: number } | null;
  /** HUD absolute page jump (contents list / progress scrubber). */
  gotoPage?: { page: number; nonce: number } | null;
  onChaptersChange?: (chapters: { title: string; page: number }[]) => void;
  /** Horizontal swipe on the reading stage: 1 = next spread, -1 = previous. */
  onReadingSwipe?: (direction: 1 | -1) => void;
}

// Number of books mounted in the 3D scene at once, centered on the active one.
// Books outside this window are not rendered, keeping the scene fast no matter
// how many hundreds are loaded into the catalog below.
const RENDER_WINDOW = 13;

function CarouselScene({
  books,
  activeIndex,
  onActiveIndexChange,
  onBookSelect,
  readingBook,
  onCloseReadingBook,
  soundEnabled = true,
  onSpreadChange,
  onReadingFocusChange,
  spreadNav,
  gotoPage,
  onChaptersChange,
  variant = 'perspective-flow',
  depthPerspective = 1.2,
  tiltSensitivity = 0.4,
  autoRotate = false,
  progressRef,
  targetProgressRef,
  velocityRef,
  isDraggingRef,
}: {
  books: BookItem[];
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
  onBookSelect?: (book: BookItem) => void;
  readingBook?: BookItem | null;
  onCloseReadingBook?: () => void;
  soundEnabled?: boolean;
  onSpreadChange?: (spreadIndex: number, totalSpreads: number) => void;
  onReadingFocusChange?: (singlePage: boolean) => void;
  spreadNav?: { dir: number; nonce: number } | null;
  gotoPage?: { page: number; nonce: number } | null;
  onChaptersChange?: (chapters: { title: string; page: number }[]) => void;
  variant: CarouselVariant;
  depthPerspective: number;
  tiltSensitivity: number;
  autoRotate: boolean;
  /** Live spring position, mutated in useFrame — never triggers React renders. */
  progressRef: React.RefObject<number>;
  /** Spring destination, mutated by drag/rotate/keyboard. */
  targetProgressRef: React.RefObject<number>;
  /** Spring velocity, zeroed when a drag begins or the catalog is replaced. */
  velocityRef: React.RefObject<number>;
  /** Shared with the outer pointer handlers to pause auto-rotate mid-drag. */
  isDraggingRef: React.RefObject<boolean>;
}) {
  const hoveredRef = useRef(false);
  const wasDraggingRef = useRef(false);
  const carouselGroupRef = useRef<THREE.Group>(null);
  // Stage width decides the reading layout: a spread on tablet/desktop, one
  // full-width page on phones (a spread there renders ~8px type).
  const canvasWidth = useThree((state) => state.size.width);
  const singlePageReading = canvasWidth > 0 && canvasWidth < SINGLE_PAGE_MAX_WIDTH;
  useEffect(() => {
    onReadingFocusChange?.(singlePageReading);
  }, [singlePageReading, onReadingFocusChange]);

  // Remotion spring parameters: critically damped with physical inertia
  const springConfig = useMemo(() => ({ damping: 16, mass: 0.75, stiffness: 125 }), []);
  const N = books.length;
  const prevNRef = useRef(N);

  // Sync targetProgressRef when activeIndex changes externally (dots, arrows,
  // keyboard) — and when the ring size itself changes (Load More appends,
  // search replaces), re-wrap progress+target onto the same visual book so the
  // ring never teleports or spins through unrelated volumes.
  useEffect(() => {
    if (isDraggingRef.current || N === 0) return;

    if (prevNRef.current !== N && prevNRef.current > 0) {
      const currentMod = ((Math.round(progressRef.current) % N) + N) % N;
      let diff = ((activeIndex - currentMod + N) % N);
      if (diff > N / 2) diff -= N;
      progressRef.current += diff;
      targetProgressRef.current += diff;
      velocityRef.current = 0;
      prevNRef.current = N;
      return;
    }
    prevNRef.current = N;

    const currentMod = ((Math.round(targetProgressRef.current) % N) + N) % N;
    if (currentMod !== activeIndex) {
      // Find closest integer that wraps to activeIndex
      const diff = (activeIndex - currentMod + N) % N;
      const shortestDiff = diff > N / 2 ? diff - N : diff;
      targetProgressRef.current = targetProgressRef.current + shortestDiff;
    }
  }, [activeIndex, N, targetProgressRef, isDraggingRef, progressRef, velocityRef]);

  // Only mount books near the active index; the ring is wide on screen but the
  // far sides are barely visible, so a window keeps every catalog size fast.
  const visibleIndices = useMemo(() => {
    if (N <= RENDER_WINDOW) return new Set(Array.from({ length: N }, (_, i) => i));
    const half = Math.floor(RENDER_WINDOW / 2);
    const set = new Set<number>();
    for (let d = -half; d <= half; d++) {
      set.add(((activeIndex + d) % N + N) % N);
    }
    return set;
  }, [activeIndex, N]);

  // Frame animation loop: all spring math runs on refs, so React never
  // re-renders the scene during motion — the single biggest smoothness win.
  useFrame((state, delta) => {
    // 1. Continuous Auto-Rotate drift when enabled and idle
    if (autoRotate && !isDraggingRef.current && !readingBook && !hoveredRef.current) {
      targetProgressRef.current += delta * 0.22;
    }

    // 1b. Zero spring velocity on the frame a drag begins, so a stale kick
    //     doesn't fight the finger on release.
    if (isDraggingRef.current && !wasDraggingRef.current) {
      velocityRef.current = 0;
    }
    wasDraggingRef.current = isDraggingRef.current;

    // 2. Remotion Spring Dynamics Simulation
    const displacement = targetProgressRef.current - progressRef.current;
    const springForce = displacement * springConfig.stiffness;
    const dampingForce = velocityRef.current * springConfig.damping;
    const acceleration = (springForce - dampingForce) / springConfig.mass;
    const dt = Math.min(delta, 0.035);
    velocityRef.current += acceleration * dt;
    progressRef.current += velocityRef.current * dt;

    // 3. Report the settled-to index — only when the spring is close to its
    //    target. Reporting mid-travel would race the external-sync effect
    //    above and cancel multi-book jumps.
    if (N > 0 && Math.abs(displacement) < 0.5) {
      const rounded = ((Math.round(progressRef.current) % N) + N) % N;
      if (rounded !== activeIndex) {
        onActiveIndexChange(rounded);
      }
    }

    // 4. Smooth fade/scale transition when opening/closing reading mode
    if (carouselGroupRef.current) {
      const targetScale = readingBook ? 0.001 : 1;
      const targetY = readingBook ? -3.0 : 0.05;
      carouselGroupRef.current.scale.setScalar(
        THREE.MathUtils.lerp(carouselGroupRef.current.scale.x, targetScale, Math.min(delta * 8, 0.25))
      );
      carouselGroupRef.current.position.y = THREE.MathUtils.lerp(
        carouselGroupRef.current.position.y,
        targetY,
        Math.min(delta * 8, 0.25)
      );
    }

    // 5. Camera placement: framed to fit the whole open volume (or the single
    //    page on portrait stages) so no part of the spread is ever cropped.
        const fov = (state.camera as THREE.PerspectiveCamera).fov ?? 44;
    const target = readingBook
      ? readingCameraPlacement(state.size.width, state.size.height, fov, singlePageReading)
      : { x: 0, y: 0.15, z: 4.3 };
    const cameraLerp = Math.min(delta * 5, 1);
    state.camera.position.x = THREE.MathUtils.lerp(state.camera.position.x, target.x, cameraLerp);
    state.camera.position.z = THREE.MathUtils.lerp(state.camera.position.z, target.z, cameraLerp);
    state.camera.position.y = THREE.MathUtils.lerp(state.camera.position.y, target.y, cameraLerp);
  });

  return (
    <>
      {/* Studio Lighting */}
      <ambientLight intensity={1.05} color="#fbfbfd" />

      {/* Key Warm Sunlight / Studio Spot */}
      <directionalLight
        position={[4, 7, 5]}
        intensity={1.9}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0001}
      />

      {/* Cool Rim Light */}
      <directionalLight position={[-5, 4, -1]} intensity={0.8} color="#94a3b8" />

      {/* Under-shelf Warm Amber Reflection */}
      <pointLight position={[0, -1.8, 2.2]} intensity={0.65} color="#f59e0b" distance={9} />

      {/* Shelf Platform Base */}
      <mesh position={[0, -1.26, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[22, 10]} />
        <meshStandardMaterial
          color="#c9a878"
          roughness={0.85}
          metalness={0.05}
          transparent
          opacity={0.85}
        />
      </mesh>

      {/* Subtle shelf edge trim */}
      <mesh position={[0, -1.25, 0.6]}>
        <boxGeometry args={[16, 0.015, 0.02]} />
        <meshBasicMaterial color="#b45309" transparent opacity={0.45} />
      </mesh>

      {/* MODE 1: Infinite Carousel Loop Orbital Ring */}
      <group ref={carouselGroupRef} position={[0, 0.05, 0]}>
        {books.map((book, idx) => {
          if (!visibleIndices.has(idx)) return null;
          const isActive = idx === activeIndex;

          return (
            <Book3D
              key={book.id}
              book={book}
              index={idx}
              totalBooks={N}
              progressRef={progressRef}
              variant={variant}
              depthPerspective={depthPerspective}
              tiltSensitivity={tiltSensitivity}
              autoRotate={autoRotate}
              isActive={isActive}
              onClick={() => {
                if (isActive) {
                  onBookSelect?.(book);
                } else {
                  // Spin carousel smoothly to the clicked book in shortest direction
                  const offset = ((idx - progressRef.current) % N + N) % N;
                  const shortest = offset > N / 2 ? offset - N : offset;
                  targetProgressRef.current = progressRef.current + shortest;
                  onActiveIndexChange(idx);
                }
              }}
              onHoverChange={(hovered) => {
                hoveredRef.current = hovered;
              }}
            />
          );
        })}
      </group>

      {/* MODE 2: Physical 3D Opening Book Reader */}
      {readingBook && (
        <OpenBook3D
          key={readingBook.id}
          book={readingBook}
          onClose={onCloseReadingBook || (() => {})}
          soundEnabled={soundEnabled}
          singlePage={singlePageReading}
          onSpreadChange={onSpreadChange}
          spreadNav={spreadNav}
          gotoPage={gotoPage}
          onChaptersChange={onChaptersChange}
        />
      )}
    </>
  );
}

export function BookCarouselCanvas({
  books,
  activeIndex,
  onActiveIndexChange,
  onBookSelect,
  readingBook,
  onCloseReadingBook,
  soundEnabled = true,
  onSpreadChange,
  onReadingFocusChange,
  variant = 'perspective-flow',
  depthPerspective = 1.2,
  tiltSensitivity = 0.4,
  autoRotate = false,
  cameraFov = 44,
  enableKeyboardNav = true,
  spreadNav,
  gotoPage,
  onChaptersChange,
  onReadingSwipe,
}: BookCarouselCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const isPointerDownRef = useRef(false);
  const isDraggingRef = useRef(false);
  const startXRef = useRef(0);
  const startProgressRef = useRef(0);
  const wheelThrottleRef = useRef(0);
  const progressRef = useRef(activeIndex);
  const targetProgressRef = useRef(activeIndex);
  const velocityRef = useRef(0);
  // Stable identity of the *set* of books: the first id changes when a new
  // search/filter replaces the catalog, but not when "Load More" appends.
  const catalogKey = books.length > 0 ? books[0].id : 'empty';
  const prevCatalogKeyRef = useRef(catalogKey);

  // When the catalog is replaced, snap the spring to index 0 — otherwise the
  // old progress residue would spin the ring through unrelated books.
  useEffect(() => {
    if (prevCatalogKeyRef.current !== catalogKey) {
      prevCatalogKeyRef.current = catalogKey;
      progressRef.current = 0;
      targetProgressRef.current = 0;
      velocityRef.current = 0;
    }
  }, [catalogKey]);

  // Warm the cover textures of the volumes about to rotate in, so a book never
  // pops from its procedural placeholder to its artwork mid-transition.
  useEffect(() => {
    const N = books.length;
    if (N === 0) return;
    for (let d = -3; d <= 3; d++) {
      preloadCoverTexture(books[(((activeIndex + d) % N) + N) % N]);
    }
  }, [activeIndex, books]);

  // Pause the WebGL loop entirely while scrolled out of view
  const inView = useOnScreen(containerRef, '100px');

  // Opening a volume makes the stage taller than the space left below the
  // headline, so the stage scrolls itself into view once it has grown to
  // reading size — and the catalog position is remembered, so closing the book
  // drops the visitor back where they were instead of at the top of the page.
  const returnScrollRef = useRef<number | null>(null);
  const openedBookIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (readingBook) {
      if (returnScrollRef.current === null) {
        returnScrollRef.current = window.scrollY;
      }
      openedBookIdRef.current = readingBook.id;
      const timer = setTimeout(() => {
        const el = containerRef.current;
        if (!el) return;
        const top = window.scrollY + el.getBoundingClientRect().top - 84;
        window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
      }, 350);
      return () => clearTimeout(timer);
    }

    const bookId = openedBookIdRef.current;
    const restoreTo = returnScrollRef.current;
    openedBookIdRef.current = null;
    returnScrollRef.current = null;
    if (restoreTo === null) return;

    // Prefer the catalog card the volume was opened from: the reader resizes
    // the stage, and browser scroll anchoring makes a stored pixel offset land
    // in the wrong place — the card is where the visitor expects to be back.
    const card = bookId
      ? document.querySelector<HTMLElement>(`[data-book-id="${bookId.replace(/"/g, '\\"')}"]`)
      : null;
    if (card) {
      card.scrollIntoView({ block: 'center', behavior: 'smooth' });
    } else {
      window.scrollTo({ top: restoreTo, behavior: 'smooth' });
    }
  }, [readingBook]);

  // Keyboard navigation — only while the carousel is actually on screen
  useEffect(() => {
    if (!enableKeyboardNav || readingBook || !inView) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) {
        return;
      }

      const N = books.length;
      if (N === 0) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onActiveIndexChange(((activeIndex - 1) % N + N) % N);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        onActiveIndexChange((activeIndex + 1) % N);
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onBookSelect?.(books[activeIndex]);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enableKeyboardNav, activeIndex, books, onActiveIndexChange, onBookSelect, readingBook, inView]);

  // Swipe-to-turn on the reading stage. The carousel's own drag is disabled
  // while a volume is open, so a horizontal flick here turns a page instead.
  const readingSwipeRef = useRef({ x: 0, y: 0, t: 0 });

  // Pointer dragging: the ring follows the finger live (progress is mutated
  // directly), then the spring snaps it to the nearest book on release.
  const handlePointerDown = (e: React.PointerEvent) => {
    if (readingBook) {
      readingSwipeRef.current = { x: e.clientX, y: e.clientY, t: Date.now() };
      return;
    }
    isPointerDownRef.current = true;
    isDraggingRef.current = true;
    startXRef.current = e.clientX;
    startProgressRef.current = progressRef.current;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Pointer capture is a progressive enhancement
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isPointerDownRef.current || readingBook) return;
    const deltaX = e.clientX - startXRef.current;
    progressRef.current = startProgressRef.current - deltaX * 0.004;
    targetProgressRef.current = progressRef.current;
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (readingBook) {
      const start = readingSwipeRef.current;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      const elapsed = Date.now() - start.t;
      // A deliberate horizontal flick: far enough, mostly horizontal, quick
      // enough not to be a slow drag, and not a scroll.
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4 && elapsed < 900) {
        onReadingSwipe?.(dx < 0 ? 1 : -1);
      }
      return;
    }
    if (!isPointerDownRef.current) return;
    isPointerDownRef.current = false;
    isDraggingRef.current = false;

    const deltaX = e.clientX - startXRef.current;
    const N = books.length;
    if (N === 0) return;

    const nearest = Math.round(progressRef.current);
    if (Math.abs(deltaX) > 35) {
      // Confident swipe: advance exactly one book past the nearest snap point
      const dir = deltaX > 0 ? -1 : 1;
      const next = nearest + dir;
      targetProgressRef.current = next;
      onActiveIndexChange(((next % N) + N) % N);
    } else {
      // Small nudge: spring back to the nearest book
      targetProgressRef.current = nearest;
      onActiveIndexChange(((nearest % N) + N) % N);
    }
  };

  // Horizontal trackpad swipes scrub the carousel; vertical wheel is left
  // alone so the page keeps scrolling normally over the canvas.
  const handleWheel = (e: React.WheelEvent) => {
    if (readingBook) return;
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;

    const now = Date.now();
    if (now - wheelThrottleRef.current < 180) return;
    wheelThrottleRef.current = now;

    const N = books.length;
    if (N === 0) return;
    if (e.deltaX > 0) {
      onActiveIndexChange((activeIndex + 1) % N);
    } else {
      onActiveIndexChange(((activeIndex - 1) % N + N) % N);
    }
  };

  return (
    <div
      ref={containerRef}
      className={`relative w-full select-none touch-pan-y ${
        readingBook ? 'h-[74vh] min-h-[420px] max-h-[720px]' : 'h-[480px] md:h-[540px]'
      }`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
    >
      <Canvas
        // `percentage` keeps three's PCFShadowMap; the default (PCFSoft) is
        // deprecated in three 0.185 and logged a warning on every frame batch.
        shadows="percentage"
        dpr={[1, 1.75]}
        frameloop={inView ? 'always' : 'never'}
        performance={{ min: 0.5 }}
        camera={{ position: [0, 0.15, 4.3], fov: cameraFov }}
        gl={{
          antialias: true,
          alpha: true,
          powerPreference: 'high-performance',
        }}
        className="w-full h-full cursor-grab active:cursor-grabbing"
      >
        <CarouselScene
          books={books}
          activeIndex={activeIndex}
          onActiveIndexChange={onActiveIndexChange}
          onBookSelect={onBookSelect}
          readingBook={readingBook}
          onCloseReadingBook={onCloseReadingBook}
          soundEnabled={soundEnabled}
          onSpreadChange={onSpreadChange}
          onReadingFocusChange={onReadingFocusChange}
          spreadNav={spreadNav}
          gotoPage={gotoPage}
          onChaptersChange={onChaptersChange}
          variant={variant}
          depthPerspective={depthPerspective}
          tiltSensitivity={tiltSensitivity}
          autoRotate={autoRotate}
          progressRef={progressRef}
          targetProgressRef={targetProgressRef}
          velocityRef={velocityRef}
          isDraggingRef={isDraggingRef}
        />
      </Canvas>
    </div>
  );
}
