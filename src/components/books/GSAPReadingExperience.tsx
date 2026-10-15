'use client';

import React, { useRef } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import { BookItem } from '@/types/book';
import { proceduralCover } from '@/lib/uniqueCover';
import { BookOpen, Clock, Quote } from 'lucide-react';

if (typeof window !== 'undefined') {
  gsap.registerPlugin(ScrollTrigger);
}

interface GSAPReadingExperienceProps {
  books: BookItem[];
  onOpenSample: (book: BookItem) => void;
}

export function GSAPReadingExperience({ books, onOpenSample }: GSAPReadingExperienceProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const textRevealRef = useRef<HTMLParagraphElement>(null);
  const horizontalTrackRef = useRef<HTMLDivElement>(null);
  const trackWrapperRef = useRef<HTMLDivElement>(null);
  const pinnedSectionRef = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();

      // Motion is opt-in: everything below only runs when the visitor has not
      // asked the OS for reduced motion.
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        // 1. Scrubbing Kinetic Reveal: Words illuminate with perceptual scale & blur
        if (textRevealRef.current) {
          const words = textRevealRef.current.querySelectorAll('.scrub-word');
          if (words.length > 0) {
            gsap.fromTo(
              words,
              {
                opacity: 0.14,
                y: 8,
                scale: 0.94,
                filter: 'blur(2px)',
              },
              {
                opacity: 1,
                y: 0,
                scale: 1,
                filter: 'blur(0px)',
                stagger: 0.07,
                ease: 'power3.out',
                scrollTrigger: {
                  trigger: textRevealRef.current,
                  start: 'top 80%',
                  end: 'bottom 45%',
                  scrub: 1.2,
                },
              }
            );
          }
        }

        // 2. Horizontal Scroll Pinning: Pins section title while track pans horizontally
        if (pinnedSectionRef.current && horizontalTrackRef.current) {
          const track = horizontalTrackRef.current;
          const totalDistance = track.scrollWidth - track.clientWidth;

          if (totalDistance > 0) {
            gsap.to(track, {
              x: -totalDistance,
              ease: 'none',
              scrollTrigger: {
                trigger: pinnedSectionRef.current,
                start: 'top 12%',
                end: () => `+=${totalDistance * 1.3}`,
                pin: true,
                scrub: 1,
                invalidateOnRefresh: true,
              },
            });
          }
        }
      });

      // Reduced motion: no pin, no scrub — the shelf becomes a plain
      // natively-scrollable row so its content stays reachable.
      mm.add('(prefers-reduced-motion: reduce)', () => {
        const wrapper = trackWrapperRef.current;
        if (!wrapper) return;
        wrapper.style.overflowX = 'auto';
        return () => {
          wrapper.style.overflowX = '';
        };
      });

      return () => mm.revert();
    },
    { scope: containerRef }
  );

  const manifestoText =
    'A memorable book does not merely tell a story. It permanently reshapes how you perceive the world long after the final page is turned. We built this digital archive to preserve that quiet physical intimacy, uniting the weight of bound paper with the freedom of modern light.';

  const manifestoWords = manifestoText.split(' ');

  return (
    <div ref={containerRef} className="w-full relative">
      {/* 1. Cinematic Curator Manifesto (Sequential Scroll Scrub) */}
      <section className="py-28 md:py-40 px-4 sm:px-6 max-w-4xl mx-auto text-center relative">
        <div className="flex items-center justify-center gap-2 mb-5">
          <span className="w-6 h-px bg-amber-400/40" />
          <span className="text-xs font-mono text-amber-400 tracking-widest uppercase">
            A Note from the Curators
          </span>
          <span className="w-6 h-px bg-amber-400/40" />
        </div>
        <p
          ref={textRevealRef}
          className="text-2xl sm:text-3xl md:text-4xl lg:text-[42px] font-serif font-normal tracking-tight text-[#f4efe6] leading-[1.3] sm:leading-[1.35] text-balance"
        >
          {manifestoWords.map((word, idx) => (
            <span key={idx} className="scrub-word inline-block mr-2.5 transition-colors">
              {word}
            </span>
          ))}
        </p>
        <p className="text-xs sm:text-sm text-neutral-400 mt-8 font-sans font-medium">
          Hand-inspected editions updated weekly by our resident literary editors.
        </p>
      </section>

      {/* 2. Pinned Horizontal Shelf (Collector Editions with Human Staff Reviews) */}
      <section
        ref={pinnedSectionRef}
        className="relative w-full overflow-hidden border-y border-neutral-800/80 bg-[#17130e] py-20"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 mb-8 flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/10 text-amber-300 border border-amber-500/25 font-mono">
                Staff Selections
              </span>
              <span className="text-xs text-neutral-500">•</span>
              <span className="text-xs text-neutral-400 font-medium">Essential Autumn Reading</span>
            </div>
            <h3 className="text-2xl sm:text-3xl font-serif font-normal text-[#f4efe6] tracking-tight">
              Volumes our editors couldn&apos;t put down
            </h3>
          </div>
          <p className="text-xs sm:text-sm text-neutral-400 max-w-md leading-relaxed">
            Scroll horizontally to review staff perspectives, estimated reading durations, and Audible companion lengths.
          </p>
        </div>

        {/* Sliding Horizontal Cards Track — capped so the pinned scroll
            distance stays proportional no matter how large the catalog grows */}
        <div ref={trackWrapperRef} className="w-full overflow-hidden pl-4 sm:pl-6">
          <div ref={horizontalTrackRef} className="flex gap-6 w-max pb-6">
            {books.slice(0, 12).map((book) => (
              <div
                key={book.id}
                className="w-[320px] sm:w-[380px] shrink-0 p-6 rounded-2xl editorial-glass hover:border-amber-400/40 transition-all duration-300 shadow-2xl flex flex-col justify-between group"
              >
                <div>
                  {/* Book Cover Image with spine lighting */}
                  <div className="relative aspect-[3/4] w-full rounded-xl overflow-hidden mb-5 bg-neutral-950 shadow-inner border border-neutral-800/80">
                    <img
                      src={book.coverUrl}
                      alt={`Cover of ${book.title} by ${book.author}`}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700 ease-out"
                      onError={(e) => {
                        const img = e.currentTarget;
                        if (img.dataset.coverFallback === '1') {
                          img.style.display = 'none';
                          return;
                        }
                        img.dataset.coverFallback = '1';
                        img.src = proceduralCover(book.title, book.author, book.genre, book.id);
                      }}
                    />
                    <div className="absolute inset-y-0 left-0 w-2 bg-gradient-to-r from-black/60 via-white/10 to-transparent pointer-events-none" />
                    <div className="absolute inset-0 bg-gradient-to-t from-neutral-950/90 via-transparent to-transparent" />
                    <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between">
                      <span className="px-2.5 py-1 rounded-md text-[10px] font-mono uppercase bg-neutral-950/85 text-amber-300 backdrop-blur-md border border-neutral-700/60">
                        {book.bestsellerRank || book.genre}
                      </span>
                      <span className="text-xs font-serif font-bold text-[#f4efe6] bg-neutral-950/85 px-2.5 py-0.5 rounded backdrop-blur-md border border-neutral-700/60 tabular-nums">
                        {book.pages ? `${book.pages} pp` : book.gutenbergId ? 'Full Text' : 'Archive'}
                      </span>
                    </div>
                  </div>

                  {/* Title & Author */}
                  <h4 className="text-xl font-serif font-normal text-[#f4efe6] tracking-tight group-hover:text-amber-200 transition-colors line-clamp-1">
                    {book.title}
                  </h4>
                  <p className="text-xs text-neutral-400 mt-0.5 font-normal">
                    by {book.author}
                  </p>

                  {/* Staff Review Note */}
                  <div className="mt-3.5 p-3.5 rounded-xl editorial-glass-subtle relative">
                    <Quote className="w-3.5 h-3.5 text-amber-400/40 mb-1" />
                    <p className="text-xs text-neutral-300 italic leading-relaxed font-serif font-normal">
                      &ldquo;{book.staffReview || book.description}&rdquo;
                    </p>
                  </div>
                </div>

                {/* Practical Reading Details */}
                <div className="mt-5 pt-4 border-t border-neutral-800/80 flex items-center justify-between text-xs text-neutral-400 font-sans">
                  <div className="flex items-center gap-1.5 font-mono text-neutral-400 tabular-nums">
                    <Clock className="w-3.5 h-3.5 text-amber-400" />
                    <span>{book.readingTime || `${book.pagesCount || 380} pages`}</span>
                  </div>

                  <button
                    onClick={() => onOpenSample(book)}
                    className="inline-flex items-center gap-1.5 font-semibold text-amber-400 hover:text-amber-300 transition-colors cursor-pointer active:scale-95"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    Sample Excerpt
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3. Infinite Marquee (Authentic Literary Acclaim) — one animated
          container, two identical copies so the -50% keyframe loops cleanly */}
      <section className="py-12 border-b border-neutral-800/80 bg-[#14110c] overflow-hidden select-none">
        <div className="relative flex overflow-x-hidden">
          <div className="flex w-max animate-marquee text-neutral-400 text-xs font-mono tracking-widest uppercase">
            {[0, 1].map((copy) => (
              <div
                key={copy}
                aria-hidden={copy === 1}
                className="flex gap-10 sm:gap-16 items-center pr-10 sm:pr-16 shrink-0"
              >
                <span>The New York Times Book Review</span>
                <span className="w-1 h-1 rounded-full bg-amber-400/60" />
                <span>NPR Books Annual Selection</span>
                <span className="w-1 h-1 rounded-full bg-amber-400/60" />
                <span>The Washington Post Bestseller</span>
                <span className="w-1 h-1 rounded-full bg-amber-400/60" />
                <span>Hugo &amp; Nebula Award Winner</span>
                <span className="w-1 h-1 rounded-full bg-amber-400/60" />
                <span>Wall Street Journal Critic&apos;s Pick</span>
                <span className="w-1 h-1 rounded-full bg-amber-400/60" />
                <span>Audible Narrator of the Year</span>
                <span className="w-1 h-1 rounded-full bg-amber-400/60" />
                <span>Goodreads Choice Award</span>
                <span className="w-1 h-1 rounded-full bg-amber-400/60" />
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
