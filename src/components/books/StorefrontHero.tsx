'use client';

import React, { useState, useEffect } from 'react';
import { BookShowcaseCarousel } from '@/components/books/BookShowcaseCarousel';
import { REAL_CURATED_BOOKS } from '@/data/featuredBooks';
import { BookItem, CarouselVariant } from '@/types/book';
import { fetchBooksBySubject } from '@/lib/openLibrary';
import { Play, Pause } from 'lucide-react';

interface StorefrontHeroProps {
  initialVariant?: CarouselVariant;
  onOpenSample?: (book: BookItem) => void;
  selectedCategory?: string;
  onCategoryChange?: (category: string) => void;
  books?: BookItem[];
}

export function StorefrontHero({
  initialVariant = 'perspective-flow',
  onOpenSample,
  selectedCategory = 'All',
  onCategoryChange,
  books: externalBooks,
}: StorefrontHeroProps) {
  const [variant, setVariant] = useState<CarouselVariant>(initialVariant);
  const [autoRotate, setAutoRotate] = useState<boolean>(false);
  const [fetchedBooks, setFetchedBooks] = useState<BookItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  // When category changes and externalBooks is not provided, fetch or filter real books
  useEffect(() => {
    if (externalBooks && externalBooks.length > 0) return;

    let isCancelled = false;
    if (selectedCategory === 'All') {
      setFetchedBooks([]);
      return;
    }

    const subjectMap: Record<string, string> = {
      'Sci-Fi': 'science_fiction',
      'Classic Literature': 'classic_literature',
      'Philosophy': 'philosophy',
      'Mystery': 'mystery',
      'Fantasy': 'fantasy',
      'History': 'history',
      'Psychology': 'psychology',
      'Adventure': 'adventure',
      'Literary Fiction': 'fiction',
    };

    const subject = subjectMap[selectedCategory];
    if (subject) {
      setIsLoading(true);
      fetchBooksBySubject(subject, 18)
        .then((fetched) => {
          if (!isCancelled && fetched && fetched.length > 0) {
            setFetchedBooks(fetched);
          }
        })
        .catch(() => {
          if (!isCancelled) {
            const filtered = REAL_CURATED_BOOKS.filter(
              (b) => b.genre.toLowerCase() === selectedCategory.toLowerCase()
            );
            setFetchedBooks(filtered.length > 0 ? filtered : REAL_CURATED_BOOKS);
          }
        })
        .finally(() => {
          if (!isCancelled) setIsLoading(false);
        });
    } else {
      const filtered = REAL_CURATED_BOOKS.filter(
        (b) => b.genre.toLowerCase() === selectedCategory.toLowerCase()
      );
      setFetchedBooks(filtered.length > 0 ? filtered : REAL_CURATED_BOOKS);
    }

    return () => {
      isCancelled = true;
    };
  }, [selectedCategory, externalBooks]);

  const booksToDisplay =
    externalBooks && externalBooks.length > 0
      ? externalBooks
      : fetchedBooks.length > 0
      ? fetchedBooks
      : REAL_CURATED_BOOKS;

  const genres = [
    'All',
    'Sci-Fi',
    'Classic Literature',
    'Philosophy',
    'Mystery',
    'Fantasy',
    'History',
    'Psychology',
    'Adventure',
  ];

  return (
    <section
      id="hero-3d"
      className="relative w-full min-h-[660px] bg-[#090807] text-neutral-100 overflow-hidden pt-8 pb-12 lg:pt-12 lg:pb-16 border-b border-neutral-800/60"
    >
      {/* Warm ambient depth lighting */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[720px] h-[320px] bg-amber-600/5 blur-[160px] pointer-events-none rounded-full" />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 relative z-10">
        {/* Editorial Headline */}
        <div className="max-w-4xl mx-auto text-center mb-8 sm:mb-10">
          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full text-[11px] font-mono uppercase tracking-[0.22em] bg-neutral-900/80 text-amber-300/90 border border-neutral-800 mb-4 shadow-sm">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
            <span>Open Library Archival Collection</span>
          </div>

          <h1 className="text-[clamp(2.4rem,4.8vw,4.5rem)] font-serif tracking-tight text-[#f4efe6] leading-[1.1] text-balance cursor-default max-w-4xl mx-auto">
            Timeless Literature in Real-Time 3D
          </h1>

          <p className="text-neutral-400 text-sm sm:text-base mt-3 max-w-xl mx-auto leading-relaxed font-sans font-normal">
            Real cloth textures, authentic foil-stamped spines, and physical page acoustics from the global library archive.
          </p>

          {/* Discreet Control Bar: Genre Navigator & Carousel Toggle */}
          <div className="flex flex-wrap items-center justify-center gap-2.5 mt-6">
            {/* Genre Filter Pills */}
            <div className="flex items-center editorial-glass-subtle rounded-full p-1 border border-neutral-800/80">
              {genres.map((g) => (
                <button
                  key={g}
                  onClick={() => onCategoryChange ? onCategoryChange(g) : null}
                  className={`px-3 py-1 rounded-full text-xs font-medium transition-all duration-200 cursor-pointer ${
                    selectedCategory === g
                      ? 'bg-amber-400 text-neutral-950 font-semibold shadow-sm'
                      : 'text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>

            {/* Arrangement Switch: Coverflow vs Shelf */}
            <div className="hidden sm:flex items-center editorial-glass-subtle rounded-full p-1 border border-neutral-800/80 text-xs">
              <button
                onClick={() => setVariant('perspective-flow')}
                className={`px-3 py-1 rounded-full font-medium transition-all cursor-pointer ${
                  variant === 'perspective-flow'
                    ? 'bg-white/10 text-[#f4efe6] font-semibold'
                    : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                Coverflow
              </button>
              <button
                onClick={() => setVariant('book-shelf-flow')}
                className={`px-3 py-1 rounded-full font-medium transition-all cursor-pointer ${
                  variant === 'book-shelf-flow'
                    ? 'bg-white/10 text-[#f4efe6] font-semibold'
                    : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                Shelf
              </button>
            </div>

            {/* Auto Drift Toggle */}
            <button
              onClick={() => setAutoRotate(!autoRotate)}
              className={`px-3 py-1 rounded-full text-xs font-medium flex items-center gap-1.5 transition-all cursor-pointer border ${
                autoRotate
                  ? 'bg-amber-400/20 text-amber-300 border-amber-400/40'
                  : 'editorial-glass-subtle text-neutral-400 border-neutral-800 hover:text-neutral-200'
              }`}
              title={autoRotate ? 'Pause gentle 3D rotation' : 'Enable gentle 3D rotation'}
            >
              {autoRotate ? <Pause className="w-3 h-3 text-amber-400" /> : <Play className="w-3 h-3 text-neutral-400" />}
              <span>{autoRotate ? 'Rotating' : 'Auto Drift'}</span>
            </button>
          </div>
        </div>

        {/* 3D Book Showcase Carousel (Totally Unobstructed) */}
        <div className="relative">
          {isLoading && (
            <div className="absolute top-4 right-4 z-30 px-3 py-1 rounded-full bg-neutral-900/90 text-amber-300 text-xs border border-neutral-800 flex items-center gap-2 font-mono shadow-xl animate-pulse">
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
              <span>Fetching Open Library...</span>
            </div>
          )}

          <BookShowcaseCarousel
            books={booksToDisplay}
            variant={variant}
            depthPerspective={1.2}
            tiltSensitivity={0.4}
            autoRotate={autoRotate}
            cameraFov={44}
            enableKeyboardNav={true}
            onBookSelect={undefined}
            onQuickReadSample={onOpenSample}
          />
        </div>

        {/* Clean, Non-intrusive Stage Interaction Hint */}
        <div className="mt-3 flex items-center justify-center gap-4 text-xs text-neutral-500 font-mono select-none text-center">
          <span>Drag or use Arrow keys to browse volumes</span>
          <span>•</span>
          <span className="text-amber-400/80">Click cover to open in 3D</span>
        </div>
      </div>
    </section>
  );
}

export default StorefrontHero;

