'use client';

import React, { useRef, useState, useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame, ThreeEvent } from '@react-three/fiber';
import { BookItem, CarouselVariant } from '@/types/book';
import {
  createPageEdgeTexture,
  createSpineTexture,
  createBackCoverTexture,
  createFallbackCoverTexture,
  getCachedCoverTexture,
  loadCoverTexture,
} from './textures';

interface Book3DProps {
  book: BookItem;
  index: number;
  totalBooks: number;
  /** Live carousel position, mutated in useFrame — keeps motion off the React render path. */
  progressRef: React.RefObject<number>;
  variant: CarouselVariant;
  depthPerspective: number;
  tiltSensitivity: number;
  autoRotate: boolean;
  isActive: boolean;
  onClick: () => void;
  onHoverChange: (hovered: boolean) => void;
}

export function Book3D({
  book,
  index,
  totalBooks,
  progressRef,
  variant,
  depthPerspective,
  tiltSensitivity,
  autoRotate,
  isActive,
  onClick,
  onHoverChange,
}: Book3DProps) {
  const groupRef = useRef<THREE.Group>(null);
  const meshGroupRef = useRef<THREE.Group>(null);
  // Books mount mid-rotation when the ring window shifts; their first frame
  // must snap to the ring position instead of lerping in from the origin.
  const firstFrameRef = useRef(true);
  const [hovered, setHovered] = useState(false);
  const [coverTexture, setCoverTexture] = useState<THREE.Texture | null>(null);

  // Dimensions
  const width = 1.55;
  const height = 2.3;
  const spineDepth = Math.max(0.18, (book.spineWidth || 0.18) * 1.5);
  const coverBoardThickness = 0.022;

  // Cover art comes from the session-wide texture cache so a volume rotating
  // back into the ring reuses its already-uploaded texture instead of
  // re-downloading it. Cached textures are shared and never disposed here.
  useEffect(() => {
    let isMounted = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const applyFallback = () => {
      const fallback = createFallbackCoverTexture(book);
      timer = setTimeout(() => {
        if (isMounted) setCoverTexture(fallback);
      }, 0);
    };

    const cached = getCachedCoverTexture(book.coverUrl);
    if (cached) {
      // Defer the state write so the render stays sync-clean.
      timer = setTimeout(() => {
        if (isMounted) setCoverTexture(cached);
      }, 0);
    } else if (book.coverUrl) {
      loadCoverTexture(book.coverUrl).then((tex) => {
        if (!isMounted) return;
        if (tex) setCoverTexture(tex);
        else applyFallback();
      });
    } else {
      applyFallback();
    }

    return () => {
      isMounted = false;
      if (timer) clearTimeout(timer);
    };
  }, [book]);

  // Procedural textures
  const spineTexture = useMemo(() => createSpineTexture(book), [book]);
  const backCoverTexture = useMemo(() => createBackCoverTexture(book), [book]);
  const pageEdgeTexture = useMemo(() => createPageEdgeTexture(), []);

  // Materials
  const materials = useMemo(() => {
    const edgeColor = new THREE.Color(book.coverColor || '#1e293b');
    const endpaperColor = new THREE.Color('#f6f1e2');

    // 1. Front Cover Board Materials: [right, left, top, bottom, front, back]
    const frontBoardMaterials = [
      new THREE.MeshStandardMaterial({ color: edgeColor, roughness: 0.4 }),
      new THREE.MeshStandardMaterial({ color: edgeColor, roughness: 0.4 }),
      new THREE.MeshStandardMaterial({ color: edgeColor, roughness: 0.4 }),
      new THREE.MeshStandardMaterial({ color: edgeColor, roughness: 0.4 }),
      new THREE.MeshStandardMaterial({
        map: coverTexture || createFallbackCoverTexture(book),
        roughness: 0.35,
        metalness: 0.12,
      }),
      new THREE.MeshStandardMaterial({ color: endpaperColor, roughness: 0.7 }),
    ];

    // 2. Back Cover Board Materials: [right, left, top, bottom, front, back]
    const backBoardMaterials = [
      new THREE.MeshStandardMaterial({ color: edgeColor, roughness: 0.4 }),
      new THREE.MeshStandardMaterial({ color: edgeColor, roughness: 0.4 }),
      new THREE.MeshStandardMaterial({ color: edgeColor, roughness: 0.4 }),
      new THREE.MeshStandardMaterial({ color: edgeColor, roughness: 0.4 }),
      new THREE.MeshStandardMaterial({ color: endpaperColor, roughness: 0.7 }),
      new THREE.MeshStandardMaterial({
        map: backCoverTexture,
        roughness: 0.4,
      }),
    ];

    // 3. Spine Material
    const spineMaterial = new THREE.MeshStandardMaterial({
      map: spineTexture,
      roughness: 0.38,
      metalness: 0.18,
    });

    // 4. Inner Paper Page Block: [right, left, top, bottom, front, back]
    const pagesMaterials = [
      new THREE.MeshStandardMaterial({
        map: pageEdgeTexture,
        roughness: 0.85,
      }), // exposed right paper edge
      new THREE.MeshStandardMaterial({ color: '#f5f0e8', roughness: 0.9 }), // glued spine edge
      new THREE.MeshStandardMaterial({
        map: pageEdgeTexture,
        roughness: 0.85,
      }), // exposed top paper edge
      new THREE.MeshStandardMaterial({
        map: pageEdgeTexture,
        roughness: 0.85,
      }), // exposed bottom paper edge
      new THREE.MeshStandardMaterial({ color: '#fdfbf7', roughness: 0.8 }),
      new THREE.MeshStandardMaterial({ color: '#fdfbf7', roughness: 0.8 }),
    ];

    // 5. Headband / Ribbon trim
    const headbandMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color(book.spineColor || '#b45309'),
      roughness: 0.5,
    });

    return {
      frontBoardMaterials,
      backBoardMaterials,
      spineMaterial,
      pagesMaterials,
      headbandMaterial,
    };
  }, [book, coverTexture, backCoverTexture, spineTexture, pageEdgeTexture]);

  // Dispose materials when the set is recreated (shared textures stay cached)
  useEffect(() => {
    return () => {
      Object.values(materials).forEach((group) => {
        (Array.isArray(group) ? group : [group]).forEach((m) => m.dispose());
      });
    };
  }, [materials]);

  // Handle pointer enter/leave
  const handlePointerOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    setHovered(true);
    onHoverChange(true);
    if (typeof document !== 'undefined') {
      document.body.style.cursor = 'pointer';
    }
  };

  const handlePointerOut = () => {
    setHovered(false);
    onHoverChange(false);
    if (typeof document !== 'undefined') {
      document.body.style.cursor = 'auto';
    }
  };

  // Animation frame loop for smooth physics and positioning
  useFrame((state, delta) => {
    if (!groupRef.current) return;

    const N = totalBooks > 0 ? totalBooks : 8;
    // Continuous modulo wrapping into [-N/2, N/2]
    let offset = ((index - progressRef.current) % N + N) % N;
    if (offset > N / 2) {
      offset -= N;
    }
    const absOffset = Math.abs(offset);

    let targetX = 0;
    let targetY = 0;
    let targetZ = 0;
    let targetRotY = 0;
    const targetRotX = 0;
    const targetRotZ = 0;

    const smoothTime = Math.min(delta * 9, 0.28);

    if (variant === 'perspective-flow') {
      // Continuous 3D Orbital Carousel Loop
      const theta = (offset / (N / 2)) * (Math.PI * 0.52);
      const radiusX = 3.65;
      const radiusZ = 1.85 * depthPerspective;

      targetX = Math.sin(theta) * radiusX;
      targetZ = (Math.cos(theta) - 1) * radiusZ;
      targetRotY = -theta * 0.78;
      targetY = -absOffset * 0.035;

      if (absOffset < 0.35) {
        // Active foreground focus
        targetZ += hovered ? 0.38 : 0.2;
        targetY += hovered ? 0.12 : 0.03;
        targetRotY += hovered ? 0 : 0.05;
      }
    } else {
      // Bookshelf Flow with continuous wrap
      const spacing = 1.15;
      targetX = offset * spacing;
      targetZ = -absOffset * 0.32 * depthPerspective;
      targetRotY = -Math.sign(offset) * Math.min(0.4, absOffset * 0.2);
      targetY = absOffset < 0.35 ? (hovered ? 0.12 : 0.04) : 0;
    }

    // Pointer Hover Tilt Physics
    if (hovered && meshGroupRef.current) {
      const tiltX = -state.pointer.y * tiltSensitivity * 0.45;
      const tiltY = state.pointer.x * tiltSensitivity * 0.6;
      meshGroupRef.current.rotation.x = THREE.MathUtils.lerp(
        meshGroupRef.current.rotation.x,
        tiltX,
        smoothTime * 1.5
      );
      meshGroupRef.current.rotation.y = THREE.MathUtils.lerp(
        meshGroupRef.current.rotation.y,
        tiltY,
        smoothTime * 1.5
      );
    } else if (meshGroupRef.current) {
      meshGroupRef.current.rotation.x = THREE.MathUtils.lerp(
        meshGroupRef.current.rotation.x,
        0,
        smoothTime
      );
      meshGroupRef.current.rotation.y = THREE.MathUtils.lerp(
        meshGroupRef.current.rotation.y,
        0,
        smoothTime
      );
    }

    // Auto-rotate subtle floating breathing idle animation when enabled or active
    if (autoRotate && isActive) {
      const breathTime = state.clock.getElapsedTime();
      targetY += Math.sin(breathTime * 1.8) * 0.04;
      targetRotY += Math.sin(breathTime * 1.2) * 0.05;
    }

    // First frame of a newly mounted volume: place it exactly where the ring
    // is, otherwise it would glide in through the centre of the stage.
    if (firstFrameRef.current) {
      firstFrameRef.current = false;
      groupRef.current.position.set(targetX, targetY, targetZ);
      groupRef.current.rotation.set(targetRotX, targetRotY, targetRotZ);
      return;
    }

    // Lerp group coordinates for 60/120fps fluid responsiveness
    groupRef.current.position.x = THREE.MathUtils.lerp(
      groupRef.current.position.x,
      targetX,
      smoothTime
    );
    groupRef.current.position.y = THREE.MathUtils.lerp(
      groupRef.current.position.y,
      targetY,
      smoothTime
    );
    groupRef.current.position.z = THREE.MathUtils.lerp(
      groupRef.current.position.z,
      targetZ,
      smoothTime
    );

    groupRef.current.rotation.y = THREE.MathUtils.lerp(
      groupRef.current.rotation.y,
      targetRotY,
      smoothTime
    );
    groupRef.current.rotation.x = THREE.MathUtils.lerp(
      groupRef.current.rotation.x,
      targetRotX,
      smoothTime
    );
    groupRef.current.rotation.z = THREE.MathUtils.lerp(
      groupRef.current.rotation.z,
      targetRotZ,
      smoothTime
    );
  });

  return (
    <group
      ref={groupRef}
      onClick={(e) => {
        e.stopPropagation();
        if (e.delta > 4) return; // a carousel drag-release is not a tap
        onClick();
      }}
      onPointerOver={handlePointerOver}
      onPointerOut={handlePointerOut}
    >
      <group ref={meshGroupRef}>
        {/* 1. FRONT COVER BOARD (+Z) */}
        <mesh
          position={[0, 0, spineDepth / 2 - coverBoardThickness / 2]}
          castShadow
          receiveShadow
          material={materials.frontBoardMaterials}
        >
          <boxGeometry args={[width, height, coverBoardThickness]} />
        </mesh>

        {/* 2. BACK COVER BOARD (-Z) */}
        <mesh
          position={[0, 0, -spineDepth / 2 + coverBoardThickness / 2]}
          castShadow
          receiveShadow
          material={materials.backBoardMaterials}
        >
          <boxGeometry args={[width, height, coverBoardThickness]} />
        </mesh>

        {/* 3. ROUNDED BEVELED SPINE (-X edge) */}
        <mesh
          position={[-width / 2, 0, 0]}
          rotation={[0, -Math.PI / 2, 0]}
          castShadow
          receiveShadow
          material={materials.spineMaterial}
        >
          {/* Spine width corresponds to spineDepth, height matches book height */}
          <cylinderGeometry
            args={[
              spineDepth / 2,
              spineDepth / 2,
              height,
              18,
              1,
              false,
              -Math.PI / 2,
              Math.PI
            ]}
          />
        </mesh>

        {/* 4. INNER RECESSED PAPER PAGE STACK */}
        <mesh
          position={[0.02, 0, 0]}
          castShadow
          receiveShadow
          material={materials.pagesMaterials}
        >
          <boxGeometry
            args={[
              width - 0.04,
              height - 0.06,
              spineDepth - coverBoardThickness * 2 - 0.005,
            ]}
          />
        </mesh>

        {/* 5. TOP & BOTTOM DECORATIVE HEADBANDS */}
        <mesh
          position={[-width / 2 + 0.015, height / 2 - 0.03, 0]}
          material={materials.headbandMaterial}
        >
          <boxGeometry args={[0.03, 0.015, spineDepth - 0.02]} />
        </mesh>
        <mesh
          position={[-width / 2 + 0.015, -height / 2 + 0.03, 0]}
          material={materials.headbandMaterial}
        >
          <boxGeometry args={[0.03, 0.015, spineDepth - 0.02]} />
        </mesh>

        {/* 6. SOFT CONTACT REFLECTION SHADOW PLANE */}
        <mesh
          position={[0, -height / 2 - 0.02, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <planeGeometry args={[width * 1.3, spineDepth * 2.8]} />
          <meshBasicMaterial
            color="#000000"
            transparent
            opacity={isActive ? (hovered ? 0.3 : 0.24) : 0.14}
          />
        </mesh>
      </group>
    </group>
  );
}
