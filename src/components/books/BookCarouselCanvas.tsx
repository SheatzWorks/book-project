'use client';

import React, { useRef, useEffect, useMemo } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { BookItem, CarouselVariant } from '@/types/book';
import { Book3D } from './Book3D';
import { useOnScreen } from '@/lib/ui-hooks';
import { preloadCoverTexture } from './textures';

interface BookCarouselCanvasProps {
  books: BookItem[];
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
  onBookSelect?: (book: BookItem) => void;
  variant?: CarouselVariant;
  depthPerspective?: number;
  tiltSensitivity?: number;
  autoRotate?: boolean;
  cameraFov?: number;
  enableKeyboardNav?: boolean;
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

  // Spring parameters: critically damped with physical inertia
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
      let diff = (activeIndex - currentMod + N) % N;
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
      const diff = (activeIndex - currentMod + N) % N;
      const shortestDiff = diff > N / 2 ? diff - N : diff;
      targetProgressRef.current = targetProgressRef.current + shortestDiff;
    }
  }, [activeIndex, N, targetProgressRef, isDraggingRef, progressRef, velocityRef]);

  // Only mount books near the active index to keep every catalog size fast.
  const visibleIndices = useMemo(() => {
    if (N <= RENDER_WINDOW) return new Set(Array.from({ length: N }, (_, i) => i));
    const half = Math.floor(RENDER_WINDOW / 2);
    const set = new Set<number>();
    for (let d = -half; d <= half; d++) {
      set.add(((activeIndex + d) % N + N) % N);
    }
    return set;
  }, [activeIndex, N]);

  useFrame((state, delta) => {
    // 1. Continuous Auto-Rotate drift when enabled and idle
    if (autoRotate && !isDraggingRef.current && !hoveredRef.current) {
      targetProgressRef.current += delta * 0.22;
    }

    // 1b. Zero spring velocity on the frame a drag begins.
    if (isDraggingRef.current && !wasDraggingRef.current) {
      velocityRef.current = 0;
    }
    wasDraggingRef.current = isDraggingRef.current;

    // 2. Spring Dynamics Simulation
    const displacement = targetProgressRef.current - progressRef.current;
    const springForce = displacement * springConfig.stiffness;
    const dampingForce = velocityRef.current * springConfig.damping;
    const acceleration = (springForce - dampingForce) / springConfig.mass;
    const dt = Math.min(delta, 0.035);
    velocityRef.current += acceleration * dt;
    progressRef.current += velocityRef.current * dt;

    // 3. Report the settled-to index only when close to its target.
    if (N > 0 && Math.abs(displacement) < 0.5) {
      const rounded = ((Math.round(progressRef.current) % N) + N) % N;
      if (rounded !== activeIndex) {
        onActiveIndexChange(rounded);
      }
    }

    // 4. Camera rests smoothly in front of the orbital ring.
    const cameraLerp = Math.min(delta * 5, 1);
    state.camera.position.x = THREE.MathUtils.lerp(state.camera.position.x, 0, cameraLerp);
    state.camera.position.y = THREE.MathUtils.lerp(state.camera.position.y, 0.15, cameraLerp);
    state.camera.position.z = THREE.MathUtils.lerp(state.camera.position.z, 4.3, cameraLerp);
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

      {/* Infinite Carousel Loop Orbital Ring */}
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
    </>
  );
}

export function BookCarouselCanvas({
  books,
  activeIndex,
  onActiveIndexChange,
  onBookSelect,
  variant = 'perspective-flow',
  depthPerspective = 1.2,
  tiltSensitivity = 0.4,
  autoRotate = false,
  cameraFov = 44,
  enableKeyboardNav = true,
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
  const catalogKey = books.length > 0 ? books[0].id : 'empty';
  const prevCatalogKeyRef = useRef(catalogKey);

  // When the catalog is replaced, snap the spring to index 0.
  useEffect(() => {
    if (prevCatalogKeyRef.current !== catalogKey) {
      prevCatalogKeyRef.current = catalogKey;
      progressRef.current = 0;
      targetProgressRef.current = 0;
      velocityRef.current = 0;
    }
  }, [catalogKey]);

  // Warm the cover textures of the volumes about to rotate in.
  useEffect(() => {
    const N = books.length;
    if (N === 0) return;
    for (let d = -3; d <= 3; d++) {
      preloadCoverTexture(books[(((activeIndex + d) % N) + N) % N]);
    }
  }, [activeIndex, books]);

  // Pause the WebGL loop entirely while scrolled out of view.
  const inView = useOnScreen(containerRef, '100px');

  // Keyboard navigation while the carousel is on screen.
  useEffect(() => {
    if (!enableKeyboardNav || !inView) return;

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
  }, [enableKeyboardNav, activeIndex, books, onActiveIndexChange, onBookSelect, inView]);

  const handlePointerDown = (e: React.PointerEvent) => {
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
    if (!isPointerDownRef.current) return;
    const deltaX = e.clientX - startXRef.current;
    progressRef.current = startProgressRef.current - deltaX * 0.004;
    targetProgressRef.current = progressRef.current;
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!isPointerDownRef.current) return;
    isPointerDownRef.current = false;
    isDraggingRef.current = false;

    const deltaX = e.clientX - startXRef.current;
    const N = books.length;
    if (N === 0) return;

    const nearest = Math.round(progressRef.current);
    if (Math.abs(deltaX) > 35) {
      const dir = deltaX > 0 ? -1 : 1;
      const next = nearest + dir;
      targetProgressRef.current = next;
      onActiveIndexChange(((next % N) + N) % N);
    } else {
      targetProgressRef.current = nearest;
      onActiveIndexChange(((nearest % N) + N) % N);
    }
  };

  // Horizontal trackpad swipes scrub the carousel; vertical wheel scrolls the page.
  const handleWheel = (e: React.WheelEvent) => {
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
      className="relative w-full select-none touch-pan-y h-[480px] md:h-[540px]"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
    >
      <Canvas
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
