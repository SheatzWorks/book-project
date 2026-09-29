'use client';

import React, { useEffect, useRef } from 'react';
import anime from '@/lib/anime';

interface ArchivalFlourishProps {
  className?: string;
  label?: string;
}

export function ArchivalFlourish({ className = '', label = 'ARCHIVAL FIRST EDITION' }: ArchivalFlourishProps) {
  const pathRef1 = useRef<SVGPathElement>(null);
  const pathRef2 = useRef<SVGPathElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pathRef1.current || !pathRef2.current) return;

    // Anime.js SVG strokeDashoffset line-drawing animation
    const len1 = pathRef1.current.getTotalLength ? pathRef1.current.getTotalLength() : 120;
    const len2 = pathRef2.current.getTotalLength ? pathRef2.current.getTotalLength() : 120;

    pathRef1.current.style.strokeDasharray = `${len1}`;
    pathRef1.current.style.strokeDashoffset = `${len1}`;
    pathRef2.current.style.strokeDasharray = `${len2}`;
    pathRef2.current.style.strokeDashoffset = `${len2}`;

    anime({
      targets: [pathRef1.current, pathRef2.current],
      strokeDashoffset: [len1, 0],
      duration: 1400,
      delay: 200,
      easing: 'easeInOutCubic',
    });
  }, []);

  return (
    <div ref={containerRef} className={`inline-flex items-center gap-3 select-none ${className}`}>
      {/* Left Wing SVG Line */}
      <svg width="44" height="12" viewBox="0 0 44 12" fill="none" className="shrink-0">
        <path
          ref={pathRef1}
          d="M0 6H34M34 6L28 1M34 6L28 11M42 6H44"
          stroke="#e6af5d"
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeOpacity="0.7"
        />
      </svg>

      <span className="text-[10px] font-mono tracking-[0.25em] uppercase text-amber-300/90 font-medium">
        {label}
      </span>

      {/* Right Wing SVG Line */}
      <svg width="44" height="12" viewBox="0 0 44 12" fill="none" className="shrink-0">
        <path
          ref={pathRef2}
          d="M44 6H10M10 6L16 1M10 6L16 11M2 6H0"
          stroke="#e6af5d"
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeOpacity="0.7"
        />
      </svg>
    </div>
  );
}

export default ArchivalFlourish;
