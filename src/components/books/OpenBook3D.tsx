'use client';

import React, { useRef, useState, useMemo, useEffect } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { BookItem } from '@/types/book';
import {
  createOpenPageTexture,
  createPageEdgeTexture,
  createSpineTexture,
  createFallbackCoverTexture,
  getCachedCoverTexture,
  loadCoverTexture,
} from './textures';
import { playPageFlipSound } from './sound';

import { useGutenbergPages } from '@/lib/useGutenbergPages';
import { loadReadingPosition, saveReadingPosition } from '@/lib/readingProgress';

interface OpenBook3DProps {
  book: BookItem;
  onClose: () => void;
  soundEnabled?: boolean;
  /** Narrow stage: show one full page instead of a two-page spread. */
  singlePage?: boolean;
  onSpreadChange?: (spreadIndex: number, totalSpreads: number) => void;
  /** External spread navigation from the HUD (Next/Prev Spread buttons). */
  spreadNav?: { dir: number; nonce: number } | null;
  /** Absolute jump from the HUD contents list / progress scrubber. */
  gotoPage?: { page: number; nonce: number } | null;
  /** Reports where each chapter starts so the HUD can list them. */
  onChaptersChange?: (chapters: { title: string; page: number }[]) => void;
}

/** Physical page dimensions of the 3D volume (shared with the camera framing). */
export const BOOK_PAGE_WIDTH = 1.5;
export const BOOK_PAGE_HEIGHT = 2.2;
/** Distance from the stage origin to the reading stand. */
export const READING_BOOK_Z = 0.55;

/**
 * Stage width (canvas CSS px) below which the reader shows one page at a time.
 * Fitting a spread onto a phone squeezes the type to ~8px, so the reader fills
 * the screen with a single page there. Wider stages keep the spread.
 */
export const SINGLE_PAGE_MAX_WIDTH = 460;

/**
 * Camera placement that fits the pages on any canvas size, leaving room for the
 * floating reading HUD above and below them. A spread is framed on wide
 * stages; a single recto page is framed (and centred) on narrow ones.
 */
export function readingCameraPlacement(
  width: number,
  height: number,
  fovDeg: number,
  singlePage = false
): { x: number; y: number; z: number } {
  const aspect = height > 0 ? width / height : 1;
  const vFov = (fovDeg * Math.PI) / 180;
  const framedWidth = singlePage ? BOOK_PAGE_WIDTH : BOOK_PAGE_WIDTH * 2;
  // Keep ~14% of the viewport free at top and bottom for the HUD bars. A single
  // page can use more of the stage: there is no facing page to keep in frame.
  const usableHeight = singlePage ? 0.84 : 0.72;
  const distForHeight = BOOK_PAGE_HEIGHT / 2 / (Math.tan(vFov / 2) * usableHeight);
  const distForWidth = framedWidth / 2 / (Math.tan(vFov / 2) * aspect * 0.96);
  const z = Math.min(12, Math.max(2.4, Math.max(distForHeight, distForWidth) + READING_BOOK_Z));
  // Slide the camera onto the right-hand page (the one being read) so it sits
  // centred, with the page already read peeking in on the left.
  return { x: singlePage ? BOOK_PAGE_WIDTH / 2 : 0, y: 0.02, z };
}

export function OpenBook3D({
  book,
  onClose,
  soundEnabled = true,
  singlePage = false,
  onSpreadChange,
  spreadNav,
  gotoPage,
  onChaptersChange,
}: OpenBook3DProps) {
  const groupRef = useRef<THREE.Group>(null);
  const frontCoverHingeRef = useRef<THREE.Group>(null);
  const turningPageHingeRef = useRef<THREE.Group>(null);
  const [coverTexture, setCoverTexture] = useState<THREE.Texture | null>(null);

  // Dimensions
  const pageWidth = BOOK_PAGE_WIDTH;
  const pageHeight = BOOK_PAGE_HEIGHT;
  const bookThickness = 0.14;
  const coverThickness = 0.024;

  // Cover art comes from the same session cache the carousel fills, so opening
  // a volume in the reader reuses its already-uploaded texture (no reload, no
  // blank board while it downloads). Cached textures are never disposed here.
  useEffect(() => {
    let isMounted = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const apply = (tex: THREE.Texture) => {
      setCoverTexture(tex);
    };

    const cached = getCachedCoverTexture(book.coverUrl);
    if (cached) {
      timer = setTimeout(() => {
        if (isMounted) apply(cached);
      }, 0);
    } else if (book.coverUrl) {
      loadCoverTexture(book.coverUrl).then((tex) => {
        if (!isMounted) return;
        apply(tex ?? createFallbackCoverTexture(book));
      });
    } else {
      timer = setTimeout(() => {
        if (isMounted) apply(createFallbackCoverTexture(book));
      }, 0);
    }

    return () => {
      isMounted = false;
      if (timer) clearTimeout(timer);
    };
  }, [book]);

  // Real full text for Project Gutenberg volumes; generated archival
  // pages otherwise (or while the full text is still loading).
  const { pages: bookPages, isPaginating } = useGutenbergPages(book);

  // Current page spread (0 = pages 1 & 2, 2 = pages 3 & 4, etc.). Initialised
  // from the saved bookmark so reopening a volume resumes where it was left —
  // the reader is keyed per book, so this runs once per opened volume.
  const [currentSpreadIndex, setCurrentSpreadIndex] = useState(() =>
    typeof window === 'undefined' ? 0 : loadReadingPosition(book.id)
  );

  // Animation states
  const [isOpen, setIsOpen] = useState(false);
  const [isFlipping, setIsFlipping] = useState(false);
  const [flipDirection, setFlipDirection] = useState<'forward' | 'backward'>('forward');
  const flipProgressRef = useRef(0);
  const lastGotoNonceRef = useRef<number | null>(null);
  const pendingGotoRef = useRef<number | null>(null);

  // Reading cursor: each spread advances two pages. The cursor is clamped at
  // render time (never in an effect) so a shrinking text can't leave it
  // pointing past the end of the book.
  const pageStep = singlePage ? 1 : 2;
  const lastCursor = Math.max(0, bookPages.length - pageStep);
  const cursor = Math.min(currentSpreadIndex, lastCursor);

  // Notify parent of the cursor and the exact page count (the HUD derives the
  // spread numbering and the end-of-book state from those).
  useEffect(() => {
    onSpreadChange?.(cursor, Math.max(1, bookPages.length));
  }, [cursor, bookPages.length, onSpreadChange]);

  // Persist the page being read; page 1 clears the bookmark. Skipped while the
  // full text is still loading — a one-page placeholder would otherwise erase
  // the saved bookmark before the real pages arrive.
  const persistedCursorRef = useRef(currentSpreadIndex);
  useEffect(() => {
    if (cursor === persistedCursorRef.current || bookPages.length < 2 || isPaginating) return;
    persistedCursorRef.current = cursor;
    saveReadingPosition(book.id, cursor);
  }, [book.id, cursor, bookPages.length, isPaginating]);

  // Start opening animation once on mount — toggling the sound must not
  // replay the cover opening (it used to depend on `soundEnabled`).
  const soundRef = useRef(soundEnabled);
  useEffect(() => {
    soundRef.current = soundEnabled;
  }, [soundEnabled]);
  useEffect(() => {
    const timer = setTimeout(() => {
      setIsOpen(true);
      playPageFlipSound(soundRef.current);
    }, 150);
    return () => clearTimeout(timer);
  }, []);

  // Textures for the stationary pages. While the full text is loading (or on
  // the final odd page) a neighbour is missing — fall back instead of handing
  // undefined into the texture generator.
  const lastPageIndex = Math.max(0, bookPages.length - 1);
  // Spread: 1|2, 3|4 … — the recto sits one page ahead of the cursor.
  // Single page: the cursor IS the page on the stand, and the page already read
  // rests on the left leaf (blank on the very first page).
  const leftIndex = singlePage ? cursor - 1 : cursor;
  const rightIndex = singlePage ? cursor : cursor + 1;
  const leftPageData = singlePage
    ? bookPages[leftIndex]
    : bookPages[leftIndex] || bookPages[0];
  const rightPageData = bookPages[rightIndex] || bookPages[lastPageIndex] || leftPageData;

  const leftPageTexture = useMemo(
    () => createOpenPageTexture(book, leftPageData, true),
    [book, leftPageData]
  );
  const rightPageTexture = useMemo(
    () => createOpenPageTexture(book, rightPageData, false),
    [book, rightPageData]
  );

  // Textures for the page being turned. Forward: the recto page lifts away to
  // reveal the next one. Backward: the previously passed page swings back in.
  const flipFrontData = useMemo(() => {
    return flipDirection === 'forward'
      ? rightPageData
      : bookPages[rightIndex - pageStep] || bookPages[0];
  }, [flipDirection, rightPageData, bookPages, rightIndex, pageStep]);

  const flipBackData = useMemo(() => {
    return flipDirection === 'forward'
      ? bookPages[rightIndex + pageStep] || bookPages[lastPageIndex] || rightPageData
      : rightPageData;
  }, [flipDirection, bookPages, rightIndex, pageStep, lastPageIndex, rightPageData]);

  const flipFrontTexture = useMemo(
    () => createOpenPageTexture(book, flipFrontData, false),
    [book, flipFrontData]
  );
  const flipBackTexture = useMemo(
    () => createOpenPageTexture(book, flipBackData, true),
    [book, flipBackData]
  );

  // Warm the neighbouring spreads while the browser is idle, so the next
  // page turn finds its textures already rasterised — no stutter on flip.
  useEffect(() => {
    if (bookPages.length === 0) return;
    const warm = () => {
      const targets = [
        cursor - pageStep,
        cursor + pageStep,
        cursor + pageStep * 2,
      ];
      for (const i of targets) {
        if (i < 0 || i >= bookPages.length) continue;
        createOpenPageTexture(book, bookPages[i], i % 2 === 0);
      }
    };
    const id = window.setTimeout(warm, 300);
    return () => window.clearTimeout(id);
  }, [book, bookPages, cursor, pageStep]);

  // Base materials
  const pageEdgeTexture = useMemo(() => createPageEdgeTexture(), []);
  const spineTexture = useMemo(() => createSpineTexture(book), [book]);

  // 100% Reliable Material Arrays (No invalid R3F attach syntax)
  const materials = useMemo(() => {
    const edgeColor = new THREE.Color(book.coverColor || '#1e293b');
    const edgeMat = new THREE.MeshStandardMaterial({ color: edgeColor, roughness: 0.4 });
    const endpaperMat = new THREE.MeshStandardMaterial({ color: '#f8f5ee', roughness: 0.7 });
    const coverMat = new THREE.MeshStandardMaterial({
      map: coverTexture || createFallbackCoverTexture(book),
      roughness: 0.35,
    });
    const spineMat = new THREE.MeshStandardMaterial({ map: spineTexture, roughness: 0.4 });
    const pageEdgeMat = new THREE.MeshStandardMaterial({ map: pageEdgeTexture, roughness: 0.85 });
    const paperCoreMat = new THREE.MeshStandardMaterial({ color: '#efebe2', roughness: 0.9 });
    const leftFaceMat = new THREE.MeshStandardMaterial({ map: leftPageTexture, roughness: 0.8 });
    const rightFaceMat = new THREE.MeshStandardMaterial({ map: rightPageTexture, roughness: 0.8 });

    // Front board: [right, left, top, bottom, front, inside]
    const frontBoardMaterials = [edgeMat, edgeMat, edgeMat, edgeMat, coverMat, endpaperMat];
    // Left page stack: [+X/gutter, -X/edge, +Y/edge, -Y/edge, +Z/page, -Z/back]
    const leftStackMaterials = [paperCoreMat, pageEdgeMat, pageEdgeMat, pageEdgeMat, leftFaceMat, paperCoreMat];
    // Right page stack: [+X/edge, -X/gutter, +Y/edge, -Y/edge, +Z/page, -Z/back]
    const rightStackMaterials = [pageEdgeMat, paperCoreMat, pageEdgeMat, pageEdgeMat, rightFaceMat, paperCoreMat];

    return {
      edgeMat,
      spineMat,
      frontBoardMaterials,
      leftStackMaterials,
      rightStackMaterials,
    };
  }, [book, coverTexture, spineTexture, pageEdgeTexture, leftPageTexture, rightPageTexture]);

  // Material sets are rebuilt on every page turn (page-face maps change).
  // Dispose the previous set each time or materials accumulate for the whole
  // reading session. material.dispose() never disposes the mapped textures.
  useEffect(() => {
    const unique = [
      ...new Set([
        materials.edgeMat,
        materials.spineMat,
        ...materials.frontBoardMaterials,
        ...materials.leftStackMaterials,
        ...materials.rightStackMaterials,
      ]),
    ];
    return () => {
      for (const m of unique) m.dispose();
    };
  }, [materials]);

  // Turn page actions
  const handleNextPage = () => {
    if (isFlipping || cursor >= lastCursor) return;
    pendingGotoRef.current = null;
    setCurrentSpreadIndex(cursor);
    setFlipDirection('forward');
    setIsFlipping(true);
    flipProgressRef.current = 0;
    playPageFlipSound(soundEnabled);
  };

  const handlePrevPage = () => {
    if (isFlipping || cursor <= 0) return;
    pendingGotoRef.current = null;
    setCurrentSpreadIndex(cursor);
    setFlipDirection('backward');
    setIsFlipping(true);
    flipProgressRef.current = 1;
    playPageFlipSound(soundEnabled);
  };

  // External HUD navigation (Next/Prev Spread buttons in the meta overlay).
  // Handlers are mirrored into a ref each render so the signal effect stays
  // stable while always calling the freshest closure.
  const navActionsRef = useRef({ next: () => {}, prev: () => {} });
  useEffect(() => {
    navActionsRef.current = { next: handleNextPage, prev: handlePrevPage };
  });
  // A stale signal from a previous reading session must not flip a page the
  // moment the book is reopened, so each nonce is consumed exactly once.
  const lastNavNonceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!spreadNav) return;
    if (lastNavNonceRef.current === spreadNav.nonce) return;
    lastNavNonceRef.current = spreadNav.nonce;
    if (spreadNav.dir > 0) navActionsRef.current.next();
    else navActionsRef.current.prev();
  }, [spreadNav]);

  // Absolute jump (contents list / progress scrubber / shared link). A spread
  // always starts on a left-hand page, so the target is aligned to the current
  // step. A page from a link often arrives while the text is still downloading
  // (one placeholder page — every jump would clamp to page 1), so it is kept
  // pending and applied the moment the real pages exist.
  useEffect(() => {
    if (gotoPage && lastGotoNonceRef.current !== gotoPage.nonce) {
      lastGotoNonceRef.current = gotoPage.nonce;
      pendingGotoRef.current = gotoPage.page;
    }
    const target = pendingGotoRef.current;
    if (target === null || bookPages.length < 2) return;
    const aligned = pageStep === 1 ? target : Math.floor(target / 2) * 2;
    // Wait for incremental Gutenberg pagination batches to reach the target
    // instead of clamping early (e.g. ?page=51 while only 24 pages exist).
    if (aligned > lastCursor && isPaginating) return;
    pendingGotoRef.current = null;
    setCurrentSpreadIndex(Math.min(lastCursor, Math.max(0, aligned)));
  }, [gotoPage, bookPages.length, lastCursor, pageStep, isPaginating]);

  // Chapter starts for the HUD contents list (consecutive duplicates dropped).
  useEffect(() => {
    const chapters: { title: string; page: number }[] = [];
    for (let i = 0; i < bookPages.length && chapters.length < 300; i++) {
      const heading = bookPages[i]?.chapterHeading;
      if (!heading) continue;
      if (chapters.length > 0 && chapters[chapters.length - 1].title === heading) continue;
      chapters.push({ title: heading, page: i });
    }
    onChaptersChange?.(chapters);
  }, [bookPages, onChaptersChange]);

  // Keyboard navigation for turning physical 3D book pages. Turn handlers
  // live in navActionsRef (mirrored every render above), so this listener
  // can subscribe once per onClose without stale-closure gaps.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        navActionsRef.current.next();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        navActionsRef.current.prev();
      } else if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // Frame animation loop
  useFrame((state, delta) => {
    const smoothFactor = Math.min(delta * 7, 0.25);

    // 1. Front board opening: it swings a full 180° AND drops to the far side
    //    of the book block, exactly like a hardcover opened flat on a desk.
    //    Stopping short of 180° left the board hovering in front of the verso
    //    page, so the left page appeared blank (the cover's endpaper).
    if (frontCoverHingeRef.current) {
      const hinge = frontCoverHingeRef.current;
      const targetCoverAngle = isOpen ? -Math.PI : 0;
      const targetHingeZ = isOpen ? -bookThickness / 2 - coverThickness : bookThickness / 2;
      hinge.rotation.y = THREE.MathUtils.lerp(hinge.rotation.y, targetCoverAngle, smoothFactor);
      hinge.position.z = THREE.MathUtils.lerp(hinge.position.z, targetHingeZ, smoothFactor);
    }

    // 2. 3D Page Flip Physics
    if (isFlipping && turningPageHingeRef.current) {
      const flipSpeed = delta * 2.2;

      if (flipDirection === 'forward') {
        flipProgressRef.current += flipSpeed;
        if (flipProgressRef.current >= 1) {
          flipProgressRef.current = 1;
          setIsFlipping(false);
          setCurrentSpreadIndex(Math.min(lastCursor, cursor + pageStep));
        }
      } else {
        flipProgressRef.current -= flipSpeed;
        if (flipProgressRef.current <= 0) {
          flipProgressRef.current = 0;
          setIsFlipping(false);
          setCurrentSpreadIndex(Math.max(0, cursor - pageStep));
        }
      }

      const p = Math.max(0, Math.min(1, flipProgressRef.current));
      // Remotion Easing.bezier(0.25, 1, 0.35, 1) smooth organic paper flip
      const easedP = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      turningPageHingeRef.current.rotation.y = -easedP * Math.PI;

      // Realistic physical paper curvature peaking near apex
      const arch = Math.sin(p * Math.PI) * 0.14;
      turningPageHingeRef.current.position.z = bookThickness / 2 + arch;
    }

    // Completely stationary reading stand - NO floating or bobbing
    if (groupRef.current) {
      groupRef.current.position.y = 0.02;
    }
  });

  return (
    <group ref={groupRef} position={[0, 0.02, 0.55]} rotation={[-0.10, 0, 0]}>
      {/* Dedicated reading desk illumination - crystal clear across both pages */}
      <ambientLight intensity={1.4} color="#ffffff" />
      <directionalLight position={[0, 3.5, 2.5]} intensity={1.6} color="#ffffff" />
      <pointLight position={[0, 1.2, 1.8]} intensity={1.8} color="#fffcf5" distance={6} />
      <pointLight position={[-1.5, 0.5, 1.2]} intensity={1.0} color="#ffffff" distance={4} />
      <pointLight position={[1.5, 0.5, 1.2]} intensity={1.0} color="#ffffff" distance={4} />

      {/* Table contact shadow beneath open book spread */}
      <mesh position={[0, -pageHeight / 2 - 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[pageWidth * 2.6, pageHeight * 1.4]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.22} />
      </mesh>

      {/* 1. FIXED BACK COVER & BASE (+X side) */}
      <mesh
        position={[pageWidth / 2, 0, -bookThickness / 2 - coverThickness / 2]}
        castShadow
        receiveShadow
        material={materials.edgeMat}
      >
        <boxGeometry args={[pageWidth + 0.04, pageHeight + 0.04, coverThickness]} />
      </mesh>

      {/* 2. ROUNDED SPINE IN CENTER (X = 0) */}
      <mesh
        position={[0, 0, -bookThickness / 2]}
        rotation={[0, 0, 0]}
        castShadow
        material={materials.spineMat}
      >
        <cylinderGeometry
          args={[bookThickness / 2, bookThickness / 2, pageHeight + 0.04, 16, 1, false, -Math.PI, Math.PI]}
        />
      </mesh>

      {/* 3. ARTICULATED FRONT COVER HINGE (Pivots at left spine edge X = 0) */}
      <group ref={frontCoverHingeRef} position={[0, 0, bookThickness / 2]}>
        <mesh
          position={[pageWidth / 2, 0, coverThickness / 2]}
          castShadow
          receiveShadow
          material={materials.frontBoardMaterials}
        >
          <boxGeometry args={[pageWidth + 0.04, pageHeight + 0.04, coverThickness]} />
        </mesh>
      </group>

      {/* 4. STATIONARY LEFT PAGE BLOCK (Verso spread) */}
      <group position={[-pageWidth / 2, 0, 0]}>
        <mesh
          castShadow
          receiveShadow
          material={materials.leftStackMaterials}
          onClick={(e) => {
            e.stopPropagation();
            // A swipe across the page still ends in a click — ignore drags so
            // one gesture doesn't turn two leaves.
            if (e.delta > 12) return;
            handlePrevPage();
          }}
          onPointerOver={() => {
            if (typeof document !== 'undefined') document.body.style.cursor = 'pointer';
          }}
          onPointerOut={() => {
            if (typeof document !== 'undefined') document.body.style.cursor = 'auto';
          }}
        >
          <boxGeometry args={[pageWidth, pageHeight, bookThickness]} />
        </mesh>
      </group>

      {/* 5. STATIONARY RIGHT PAGE BLOCK (Recto spread) */}
      <group position={[pageWidth / 2, 0, 0]}>
        <mesh
          castShadow
          receiveShadow
          material={materials.rightStackMaterials}
          onClick={(e) => {
            e.stopPropagation();
            if (e.delta > 12) return;
            handleNextPage();
          }}
          onPointerOver={() => {
            if (typeof document !== 'undefined') document.body.style.cursor = 'pointer';
          }}
          onPointerOut={() => {
            if (typeof document !== 'undefined') document.body.style.cursor = 'auto';
          }}
        >
          <boxGeometry args={[pageWidth, pageHeight, bookThickness]} />
        </mesh>
      </group>

      {/* 6. DYNAMIC 3D TURNING PAGE MESH (Visible while flipping) */}
      {isFlipping && (
        <group ref={turningPageHingeRef} position={[0, 0, bookThickness / 2]}>
          <mesh position={[pageWidth / 2, 0, 0.002]}>
            <planeGeometry args={[pageWidth, pageHeight, 16, 1]} />
            <meshStandardMaterial
              map={flipFrontTexture}
              roughness={0.8}
              side={THREE.FrontSide}
            />
          </mesh>
          <mesh position={[pageWidth / 2, 0, -0.002]} rotation={[0, Math.PI, 0]}>
            <planeGeometry args={[pageWidth, pageHeight, 16, 1]} />
            <meshStandardMaterial
              map={flipBackTexture}
              roughness={0.8}
              side={THREE.FrontSide}
            />
          </mesh>
        </group>
      )}
    </group>
  );
}
