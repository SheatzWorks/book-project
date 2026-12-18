'use client';

import React, { useState, useEffect } from 'react';
import { BookShowcaseCarousel } from '@/components/books/BookShowcaseCarousel';
import { REAL_CURATED_BOOKS } from '@/data/featuredBooks';
import { BookItem, CarouselVariant } from '@/types/book';
import { Play, Pause, Search } from 'lucide-react';
import { useReducedMotion } from '@/lib/ui-hooks';

interface StorefrontHeroProps {
  initialVariant?: CarouselVariant;
  books?: BookItem[];
  /** Mobile-only search field wired to the page-level search state. */
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
}

export function StorefrontHero({
  initialVariant = 'perspective-flow',
  books: externalBooks,
  searchQuery,
  onSearchChange,
}: StorefrontHeroProps) {
  const [variant, setVariant] = useState<CarouselVariant>(initialVariant);
  const [autoRotate, setAutoRotate] = useState<boolean>(true);
  const reducedMotion = useReducedMotion();

  // Disable auto-rotate when user prefers reduced motion
  useEffect(() => {
    if (reducedMotion) {
      const timer = setTimeout(() => setAutoRotate(false), 0);
      return () => clearTimeout(timer);
    }
  }, [reducedMotion]);

  const booksToDisplay =
    externalBooks && externalBooks.length > 0 ? externalBooks : REAL_CURATED_BOOKS;

  // Bound the 3D stage to 32 mounted mesh groups so frame times stay flat as
  // the catalog grows via infinite scroll.
  const stageBooks = booksToDisplay.slice(0, 32);

  return (
    <section
      id="hero-3d"
      className="relative w-full min-h-[660px] bg-[#f7f2e7] text-[#33291d] overflow-hidden pt-8 pb-12 lg:pt-12 lg:pb-16 border-b border-neutral-800/60"
    >
      {/* Warm ambient depth lighting */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[720px] h-[320px] bg-amber-600/5 blur-[160px] pointer-events-none rounded-full" />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 relative z-10">
        {/* Editorial Headline — staged entrance, disabled under reduced motion */}
        <div className="max-w-4xl mx-auto text-center mb-8 sm:mb-10">
          <div
            className="anim-hero-in inline-flex items-center gap-2 px-3.5 py-1 rounded-full text-[11px] font-mono uppercase tracking-[0.22em] bg-neutral-900/80 text-amber-700 border border-neutral-800 mb-4 shadow-sm"
            style={{ animationDelay: '40ms' }}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
            <span>Open Library Archival Collection</span>
          </div>

          <h1
            className="anim-hero-in text-[clamp(2.4rem,4.8vw,4.5rem)] font-serif tracking-tight text-[#2e261a] leading-[1.1] text-balance cursor-default max-w-4xl mx-auto"
            style={{ animationDelay: '120ms' }}
          >
            Timeless Literature in Real-Time 3D
          </h1>

          <p
            className="anim-hero-in text-neutral-400 text-sm sm:text-base mt-3 max-w-xl mx-auto leading-relaxed font-sans font-normal"
            style={{ animationDelay: '220ms' }}
          >
            Real cloth textures, authentic foil-stamped spines, and physical page acoustics from the global library archive.
          </p>

          {/* Discreet Control Bar: Carousel Display Controls */}
          <div
            className="anim-hero-in flex flex-wrap items-center justify-center gap-2.5 mt-6"
            style={{ animationDelay: '320ms' }}
          >
            {/* Arrangement Switch: Coverflow vs Shelf */}
            <div className="hidden sm:flex items-center editorial-glass-subtle rounded-full p-1 border border-neutral-800/80 text-xs">
              <button
                onClick={() => setVariant('perspective-flow')}
                className={`px-3 py-1 rounded-full font-medium transition-all cursor-pointer ${
                  variant === 'perspective-flow'
                    ? 'bg-[#3a2f1d] text-[#f7f2e7] font-semibold'
                    : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                Coverflow
              </button>
              <button
                onClick={() => setVariant('book-shelf-flow')}
                className={`px-3 py-1 rounded-full font-medium transition-all cursor-pointer ${
                  variant === 'book-shelf-flow'
                    ? 'bg-[#3a2f1d] text-[#f7f2e7] font-semibold'
                    : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                Shelf
              </button>
            </div>

            {/* Auto Drift Toggle */}
            <button
              onClick={() => setAutoRotate(!autoRotate)}
              aria-pressed={autoRotate}
              className={`px-3 py-1 rounded-full text-xs font-medium flex items-center gap-1.5 transition-all cursor-pointer border ${
                autoRotate
                  ? 'bg-amber-400/20 text-amber-700 border-amber-400/40'
                  : 'editorial-glass-subtle text-neutral-400 border-neutral-800 hover:text-neutral-200'
              }`}
              title={autoRotate ? 'Pause gentle 3D rotation' : 'Enable gentle 3D rotation'}
            >
              {autoRotate ? <Pause className="w-3 h-3 text-amber-600" /> : <Play className="w-3 h-3 text-neutral-400" />}
              <span>{autoRotate ? 'Rotating' : 'Auto Drift'}</span>
            </button>
          </div>
        </div>

        {/* Mobile search — desktop keeps the header field */}
        {onSearchChange && (
          <div className="sm:hidden mb-4 relative anim-hero-in" style={{ animationDelay: '380ms' }}>
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-500 pointer-events-none" />
            <input
              type="search"
              value={searchQuery ?? ''}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search title, author, or ISBN..."
              aria-label="Search the catalog"
              className="w-full pl-10 pr-4 py-2.5 rounded-full bg-neutral-900/80 border border-neutral-800 text-sm text-neutral-200 placeholder:text-neutral-500 focus:border-amber-400/60 focus:outline-none transition-colors"
            />
          </div>
        )}

        {/* 3D Book Showcase Carousel */}
        <div className="relative">
          <BookShowcaseCarousel
            books={stageBooks}
            variant={variant}
            depthPerspective={1.2}
            tiltSensitivity={0.4}
            autoRotate={autoRotate}
            cameraFov={44}
            enableKeyboardNav={true}
          />
        </div>

        {/* Clean, Non-intrusive Stage Interaction Hint */}
        <div className="mt-3 flex items-center justify-center gap-4 text-xs text-neutral-500 font-mono select-none text-center">
          <span>Drag or use Arrow keys to browse volumes</span>
          <span>•</span>
          <span className="text-amber-700/90">Click cover to open in 3D</span>
        </div>
      </div>
    </section>
  );
}

export default StorefrontHero;
