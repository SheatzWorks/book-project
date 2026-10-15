'use client';

import React from 'react';

interface ArchivalFlourishProps {
  className?: string;
  label?: string;
}

/**
 * Editorial divider with hand-drawn wings. The stroke draw is pure CSS
 * (see `.flourish-wing` in globals.css) so it runs without JavaScript and
 * resolves to a static line under prefers-reduced-motion.
 */
export function ArchivalFlourish({ className = '', label = 'ARCHIVAL FIRST EDITION' }: ArchivalFlourishProps) {
  return (
    <div className={`inline-flex items-center gap-3 select-none ${className}`}>
      {/* Left Wing SVG Line */}
      <svg width="44" height="12" viewBox="0 0 44 12" fill="none" className="shrink-0 flourish-wing" aria-hidden="true">
        <path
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
      <svg width="44" height="12" viewBox="0 0 44 12" fill="none" className="shrink-0 flourish-wing" aria-hidden="true">
        <path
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
