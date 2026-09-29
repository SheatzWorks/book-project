'use client';

import React, { useRef, useState, useEffect, useMemo } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { BookItem, CarouselVariant } from '@/types/book';
import { Book3D } from './Book3D';
import { OpenBook3D } from './OpenBook3D';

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
}

function CarouselScene({
  books,
  activeIndex,
  onActiveIndexChange,
  onBookSelect,
  readingBook,
  onCloseReadingBook,
  soundEnabled = true,
  onSpreadChange,
  variant = 'perspective-flow',
  depthPerspective = 1.2,
  tiltSensitivity = 0.4,
  autoRotate = false,
}: {
  books: BookItem[];
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
  onBookSelect?: (book: BookItem) => void;
  readingBook?: BookItem | null;
  onCloseReadingBook?: () => void;
  soundEnabled?: boolean;
  onSpreadChange?: (spreadIndex: number, totalSpreads: number) => void;
  variant: CarouselVariant;
  depthPerspective: number;
  tiltSensitivity: number;
  autoRotate: boolean;
}) {
  const [scrollProgress, setScrollProgress] = useState(activeIndex);
  const targetProgressRef = useRef(activeIndex);
  const velocityRef = useRef(0);
  const isDraggingRef = useRef(false);
  const carouselGroupRef = useRef<THREE.Group>(null);
  const [isHovered, setIsHovered] = useState(false);

  // Remotion spring parameters: critically damped with physical inertia
  const springConfig = useMemo(() => ({ damping: 16, mass: 0.75, stiffness: 125 }), []);

  // Sync targetProgressRef when activeIndex changes externally
  useEffect(() => {
    if (!isDraggingRef.current) {
      const N = books.length;
      const currentMod = ((Math.round(targetProgressRef.current) % N) + N) % N;
      if (currentMod !== activeIndex) {
        // Find closest integer that wraps to activeIndex
        const diff = (activeIndex - currentMod + N) % N;
        const shortestDiff = diff > N / 2 ? diff - N : diff;
        targetProgressRef.current = targetProgressRef.current + shortestDiff;
      }
    }
  }, [activeIndex, books.length]);

  // Frame animation loop with Remotion mathematical spring physics
  useFrame((state, delta) => {
    // 1. Continuous Auto-Rotate drift when enabled and idle
    if (autoRotate && !isDraggingRef.current && !readingBook && !isHovered) {
      targetProgressRef.current += delta * 0.22;
    }

    // 2. Remotion Spring Dynamics Simulation
    const displacement = targetProgressRef.current - scrollProgress;
    const springForce = displacement * springConfig.stiffness;
    const dampingForce = velocityRef.current * springConfig.damping;
    const acceleration = (springForce - dampingForce) / springConfig.mass;
    const dt = Math.min(delta, 0.035);
    velocityRef.current += acceleration * dt;
    const nextProgress = scrollProgress + velocityRef.current * dt;

    if (Math.abs(displacement) > 0.0001 || Math.abs(velocityRef.current) > 0.0001) {
      setScrollProgress(nextProgress);
    }

    // 3. Smooth fade/scale transition when opening/closing reading mode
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

    // 4. Camera zoom adjustment between carousel and 3D reading mode
    const targetCameraZ = readingBook ? 3.15 : 4.3;
    const targetCameraY = readingBook ? 0.04 : 0.15;
    state.camera.position.z = THREE.MathUtils.lerp(state.camera.position.z, targetCameraZ, delta * 5);
    state.camera.position.y = THREE.MathUtils.lerp(state.camera.position.y, targetCameraY, delta * 5);
  });

  return (
    <>
      {/* Studio Lighting */}
      <ambientLight intensity={0.9} color="#fbfbfd" />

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
          color="#09090b"
          roughness={0.85}
          metalness={0.15}
          transparent
          opacity={0.85}
        />
      </mesh>

      {/* Subtle shelf edge trim */}
      <mesh position={[0, -1.25, 0.6]}>
        <boxGeometry args={[16, 0.015, 0.02]} />
        <meshBasicMaterial color="#f59e0b" transparent opacity={0.3} />
      </mesh>

      {/* MODE 1: Infinite Carousel Loop Orbital Ring */}
      <group ref={carouselGroupRef} position={[0, 0.05, 0]}>
        {books.map((book, idx) => {
          const N = books.length;
          const currentWrapped = ((Math.round(scrollProgress) % N) + N) % N;
          const isActive = idx === currentWrapped;

          return (
            <Book3D
              key={book.id}
              book={book}
              index={idx}
              totalBooks={N}
              scrollProgress={scrollProgress}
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
                  const offset = ((idx - scrollProgress) % N + N) % N;
                  const shortest = offset > N / 2 ? offset - N : offset;
                  targetProgressRef.current = scrollProgress + shortest;
                  onActiveIndexChange(idx);
                }
              }}
              onHoverChange={setIsHovered}
            />
          );
        })}
      </group>

      {/* MODE 2: Physical 3D Opening Book Reader */}
      {readingBook && (
        <OpenBook3D
          book={readingBook}
          onClose={onCloseReadingBook || (() => {})}
          soundEnabled={soundEnabled}
          onSpreadChange={onSpreadChange}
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
  variant = 'perspective-flow',
  depthPerspective = 1.2,
  tiltSensitivity = 0.4,
  autoRotate = false,
  cameraFov = 44,
  enableKeyboardNav = true,
}: BookCarouselCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const isPointerDownRef = useRef(false);
  const startXRef = useRef(0);
  const startProgressRef = useRef(activeIndex);
  const currentProgressRef = useRef(activeIndex);

  // Keyboard navigation
  useEffect(() => {
    if (!enableKeyboardNav || readingBook) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) {
        return;
      }

      const N = books.length;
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
  }, [enableKeyboardNav, activeIndex, books, onActiveIndexChange, onBookSelect, readingBook]);

  // Continuous Pointer Dragging
  const handlePointerDown = (e: React.PointerEvent) => {
    if (readingBook) return; // Don't drag carousel while reading
    isPointerDownRef.current = true;
    startXRef.current = e.clientX;
    startProgressRef.current = activeIndex;
    currentProgressRef.current = activeIndex;
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isPointerDownRef.current || readingBook) return;
    const deltaX = e.clientX - startXRef.current;
    // Continuous drag feel
    const step = -deltaX * 0.0035;
    currentProgressRef.current = startProgressRef.current + step;
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!isPointerDownRef.current || readingBook) return;
    isPointerDownRef.current = false;

    const deltaX = e.clientX - startXRef.current;
    const threshold = 35;
    const N = books.length;

    if (Math.abs(deltaX) > threshold) {
      const stepDirection = deltaX > 0 ? -1 : 1;
      const nextIndex = ((activeIndex + stepDirection) % N + N) % N;
      onActiveIndexChange(nextIndex);
    }
  };

  // Wheel scrubbing with continuous infinite loop
  const wheelThrottleRef = useRef(0);
  const handleWheel = (e: React.WheelEvent) => {
    if (readingBook) return;
    const now = Date.now();
    if (now - wheelThrottleRef.current < 200) return;

    if (Math.abs(e.deltaX) > 25 || Math.abs(e.deltaY) > 35) {
      wheelThrottleRef.current = now;
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      const N = books.length;
      if (delta > 0) {
        onActiveIndexChange((activeIndex + 1) % N);
      } else {
        onActiveIndexChange(((activeIndex - 1) % N + N) % N);
      }
    }
  };

  return (
    <div
      ref={containerRef}
      className="relative w-full h-[480px] md:h-[540px] select-none touch-pan-y"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
    >
      <Canvas
        shadows
        dpr={[1, 2]}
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
          variant={variant}
          depthPerspective={depthPerspective}
          tiltSensitivity={tiltSensitivity}
          autoRotate={autoRotate}
        />
      </Canvas>
    </div>
  );
}
