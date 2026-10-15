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
} from './textures';
import { playPageFlipSound } from './sound';

import { useGutenbergPages } from '@/lib/useGutenbergPages';

interface OpenBook3DProps {
  book: BookItem;
  onClose: () => void;
  soundEnabled?: boolean;
  onSpreadChange?: (spreadIndex: number, totalSpreads: number) => void;
  /** External spread navigation from the HUD (Next/Prev Spread buttons). */
  spreadNav?: { dir: number; nonce: number } | null;
}

export function OpenBook3D({
  book,
  onClose,
  soundEnabled = true,
  onSpreadChange,
  spreadNav,
}: OpenBook3DProps) {
  const groupRef = useRef<THREE.Group>(null);
  const frontCoverHingeRef = useRef<THREE.Group>(null);
  const turningPageHingeRef = useRef<THREE.Group>(null);
  const [coverTexture, setCoverTexture] = useState<THREE.Texture | null>(null);

  // Dimensions
  const pageWidth = 1.5;
  const pageHeight = 2.2;
  const bookThickness = 0.14;
  const coverThickness = 0.024;

  // Load cover texture safely. Only raw-loaded covers are disposed here —
  // procedural fallbacks live in the shared texture cache and must outlive
  // this component. (Also fixes a leak of in-flight/unmounted loads.)
  const loadedCoverRef = useRef<THREE.Texture | null>(null);
  useEffect(() => {
    let isMounted = true;
    if (book.coverUrl) {
      const loader = new THREE.TextureLoader();
      loader.setCrossOrigin('anonymous');
      loader.load(
        book.coverUrl,
        (tex) => {
          if (!isMounted) {
            tex.dispose();
            return;
          }
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.generateMipmaps = true;
          loadedCoverRef.current?.dispose();
          loadedCoverRef.current = tex;
          setCoverTexture(tex);
        },
        undefined,
        () => {
          if (!isMounted) return;
          setCoverTexture(createFallbackCoverTexture(book));
        }
      );
    } else {
      const fallback = createFallbackCoverTexture(book);
      // Defer the state write so the render stays sync-clean.
      setTimeout(() => {
        if (isMounted) setCoverTexture(fallback);
      }, 0);
    }
    return () => {
      isMounted = false;
      loadedCoverRef.current?.dispose();
      loadedCoverRef.current = null;
    };
  }, [book]);

  // Real full text for Project Gutenberg volumes; generated archival
  // pages otherwise (or while the full text is still loading).
  const { pages: bookPages } = useGutenbergPages(book);

  // Current page spread (0 = pages 1 & 2, 2 = pages 3 & 4, etc.)
  const [currentSpreadIndex, setCurrentSpreadIndex] = useState(0);

  // Animation states
  const [isOpen, setIsOpen] = useState(false);
  const [isFlipping, setIsFlipping] = useState(false);
  const [flipDirection, setFlipDirection] = useState<'forward' | 'backward'>('forward');
  const flipProgressRef = useRef(0);

  // Notify parent of spread index change
  useEffect(() => {
    onSpreadChange?.(currentSpreadIndex, Math.max(1, Math.ceil(bookPages.length / 2)));
  }, [currentSpreadIndex, bookPages.length, onSpreadChange]);

  // Start opening animation upon mount
  useEffect(() => {
    const timer = setTimeout(() => {
      setIsOpen(true);
      playPageFlipSound(soundEnabled);
    }, 150);
    return () => clearTimeout(timer);
  }, [soundEnabled]);

  // Textures for stationary spreads. The right page can be missing while the
  // full text is still loading (single loading page) — fall back to the left
  // page's data rather than handing undefined into the texture generator.
  const leftPageData = bookPages[currentSpreadIndex] || bookPages[0];
  const rightPageData = bookPages[currentSpreadIndex + 1] || bookPages[1] || leftPageData;

  const leftPageTexture = useMemo(
    () => createOpenPageTexture(book, leftPageData, true),
    [book, leftPageData]
  );
  const rightPageTexture = useMemo(
    () => createOpenPageTexture(book, rightPageData, false),
    [book, rightPageData]
  );

  // Textures for flipping page
  const flipFrontData = useMemo(() => {
    return flipDirection === 'forward'
      ? rightPageData
      : bookPages[currentSpreadIndex - 1] || bookPages[0];
  }, [flipDirection, rightPageData, bookPages, currentSpreadIndex]);

  const flipBackData = useMemo(() => {
    return flipDirection === 'forward'
      ? bookPages[currentSpreadIndex + 2] || bookPages[0]
      : leftPageData;
  }, [flipDirection, bookPages, currentSpreadIndex, leftPageData]);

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
        currentSpreadIndex - 2,
        currentSpreadIndex - 1,
        currentSpreadIndex + 2,
        currentSpreadIndex + 3,
      ];
      for (const i of targets) {
        if (i < 0 || i >= bookPages.length) continue;
        createOpenPageTexture(book, bookPages[i], i % 2 === 0);
      }
    };
    const id = window.setTimeout(warm, 300);
    return () => window.clearTimeout(id);
  }, [book, bookPages, currentSpreadIndex]);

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
    if (isFlipping || currentSpreadIndex >= bookPages.length - 2) return;
    setFlipDirection('forward');
    setIsFlipping(true);
    flipProgressRef.current = 0;
    playPageFlipSound(soundEnabled);
  };

  const handlePrevPage = () => {
    if (isFlipping || currentSpreadIndex <= 0) return;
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
  useEffect(() => {
    if (!spreadNav) return;
    if (spreadNav.dir > 0) navActionsRef.current.next();
    else navActionsRef.current.prev();
  }, [spreadNav]);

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

    // 1. Cover Hinge opening animation (0 to -168 degrees)
    if (frontCoverHingeRef.current) {
      const targetCoverAngle = isOpen ? -Math.PI * 0.94 : 0;
      frontCoverHingeRef.current.rotation.y = THREE.MathUtils.lerp(
        frontCoverHingeRef.current.rotation.y,
        targetCoverAngle,
        smoothFactor
      );
    }

    // 2. 3D Page Flip Physics
    if (isFlipping && turningPageHingeRef.current) {
      const flipSpeed = delta * 2.2;

      if (flipDirection === 'forward') {
        flipProgressRef.current += flipSpeed;
        if (flipProgressRef.current >= 1) {
          flipProgressRef.current = 1;
          setIsFlipping(false);
          setCurrentSpreadIndex((prev) => Math.min(bookPages.length - 2, prev + 2));
        }
      } else {
        flipProgressRef.current -= flipSpeed;
        if (flipProgressRef.current <= 0) {
          flipProgressRef.current = 0;
          setIsFlipping(false);
          setCurrentSpreadIndex((prev) => Math.max(0, prev - 2));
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
