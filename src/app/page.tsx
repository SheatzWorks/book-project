'use client';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import { StorefrontHero } from '@/components/books/StorefrontHero';
import { REAL_CURATED_BOOKS } from '@/data/featuredBooks';
import { BookItem } from '@/types/book';
import { searchOpenLibrary, fetchBooksBySubject } from '@/lib/openLibrary';
import { InstantSampleReader } from '@/components/books/InstantSampleReader';
import { PdfDocumentReader } from '@/components/books/PdfDocumentReader';
import { GSAPReadingExperience } from '@/components/books/GSAPReadingExperience';
import { KineticBookTrailer } from '@/components/books/KineticBookTrailer';
import { ArchivalFlourish } from '@/components/books/ArchivalFlourish';
import { BookPurchaseModal } from '@/components/books/BookPurchaseModal';
import { PersonalBookshelfDrawer } from '@/components/books/PersonalBookshelfDrawer';
import anime from '@/lib/anime';
import {
  BookOpen,
  Search,
  CheckCircle2,
  X,
  ArrowUp,
  RotateCcw,
  Compass,
  Library,
  Sparkles,
  BookMarked,
  FileText,
  ShoppingBag,
  Bookmark,
  Star,
} from 'lucide-react';

export default function HomePage() {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [sampleBook, setSampleBook] = useState<BookItem | null>(null);
  const [isSampleOpen, setIsSampleOpen] = useState(false);
  const [pdfBook, setPdfBook] = useState<BookItem | null>(null);
  const [isPdfOpen, setIsPdfOpen] = useState(false);
  const [purchaseBook, setPurchaseBook] = useState<BookItem | null>(null);
  const [isPurchaseOpen, setIsPurchaseOpen] = useState(false);
  const [isBookshelfOpen, setIsBookshelfOpen] = useState(false);
  const [bookshelf, setBookshelf] = useState<BookItem[]>([]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [books, setBooks] = useState<BookItem[]>(REAL_CURATED_BOOKS);
  const [isSearching, setIsSearching] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const searchTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const categories = [
    'All',
    'Sci-Fi',
    'Classic Literature',
    'Philosophy',
    'Mystery',
    'Fantasy',
    'History',
    'Psychology',
    'Adventure',
    'Literary Fiction',
  ];

  // Load user's saved bookshelf on mount
  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('bibliotheca_my_bookshelf');
        if (stored) {
          setBookshelf(JSON.parse(stored));
        }
      } catch (err) {
        console.error('Failed to load bookshelf from storage:', err);
      }
    }
  }, []);

  // Live Open Library search and category updates
  useEffect(() => {
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    setPage(1);

    if (searchQuery.trim() !== '') {
      setIsSearching(true);
      searchTimeoutRef.current = setTimeout(async () => {
        try {
          const results = await searchOpenLibrary(searchQuery, 24, 1);
          if (results.length > 0) {
            setBooks(results);
          }
        } catch (err) {
          console.error('Search failed:', err);
        } finally {
          setIsSearching(false);
        }
      }, 350);
    } else if (selectedCategory === 'All') {
      setBooks(REAL_CURATED_BOOKS);
      setIsSearching(false);
    } else {
      setIsSearching(true);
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
      const subject = subjectMap[selectedCategory] || selectedCategory.toLowerCase();
      fetchBooksBySubject(subject, 24, 0)
        .then((fetched) => {
          if (fetched && fetched.length > 0) {
            setBooks(fetched);
          } else {
            const filtered = REAL_CURATED_BOOKS.filter(
              (b) => b.genre.toLowerCase() === selectedCategory.toLowerCase()
            );
            setBooks(filtered.length > 0 ? filtered : REAL_CURATED_BOOKS);
          }
        })
        .finally(() => setIsSearching(false));
    }

    return () => {
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    };
  }, [searchQuery, selectedCategory]);

  // Load more books function (paging through Open Library or curated archive)
  const handleLoadMore = async () => {
    setIsLoadingMore(true);
    const nextPage = page + 1;
    try {
      if (searchQuery.trim() !== '') {
        const moreResults = await searchOpenLibrary(searchQuery, 24, nextPage);
        if (moreResults.length > 0) {
          setBooks((prev) => {
            const ids = new Set(prev.map((b) => b.id));
            const newBooks = moreResults.filter((b) => !ids.has(b.id));
            return [...prev, ...newBooks];
          });
          setPage(nextPage);
          setToastMessage(`Loaded ${moreResults.length} more volumes for "${searchQuery}"`);
        } else {
          setToastMessage('No additional volumes found for this search.');
        }
      } else if (selectedCategory === 'All') {
        // Fetch diverse subjects from Open Library
        const extraSubjects = ['fantasy', 'history', 'adventure', 'biography', 'science_fiction'];
        const randomSubject = extraSubjects[nextPage % extraSubjects.length];
        const fetched = await fetchBooksBySubject(randomSubject, 24, (nextPage - 1) * 24);
        if (fetched.length > 0) {
          setBooks((prev) => {
            const ids = new Set(prev.map((b) => b.id));
            const newBooks = fetched.filter((b) => !ids.has(b.id));
            return [...prev, ...newBooks];
          });
          setPage(nextPage);
          setToastMessage(`Cataloged 24 additional volumes from Open Library`);
        }
      } else {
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
        const subject = subjectMap[selectedCategory] || selectedCategory.toLowerCase();
        const offset = (nextPage - 1) * 24;
        const fetched = await fetchBooksBySubject(subject, 24, offset);
        if (fetched.length > 0) {
          setBooks((prev) => {
            const ids = new Set(prev.map((b) => b.id));
            const newBooks = fetched.filter((b) => !ids.has(b.id));
            return [...prev, ...newBooks];
          });
          setPage(nextPage);
          setToastMessage(`Loaded 24 more ${selectedCategory} volumes`);
        }
      }
    } catch (err) {
      console.error('Failed to load more books:', err);
    } finally {
      setIsLoadingMore(false);
      setTimeout(() => setToastMessage(null), 3000);
    }
  };

  // Dynamic category counts
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { All: REAL_CURATED_BOOKS.length };
    REAL_CURATED_BOOKS.forEach((b) => {
      counts[b.genre] = (counts[b.genre] || 0) + 1;
    });
    return counts;
  }, []);

  const handleOpenSample = (book: BookItem) => {
    setSampleBook(book);
    setIsSampleOpen(true);
  };

  const handleOpenPdf = (book: BookItem) => {
    setIsSampleOpen(false);
    setPdfBook(book);
    setIsPdfOpen(true);
  };

  const handleOpenPurchase = (book: BookItem) => {
    setIsSampleOpen(false);
    setPurchaseBook(book);
    setIsPurchaseOpen(true);
  };

  const handleOpen3DVolume = (book: BookItem) => {
    setIsPdfOpen(false);
    setIsSampleOpen(false);
    setIsPurchaseOpen(false);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleRemoveFromBookshelf = (id: string) => {
    const updated = bookshelf.filter((b) => b.id !== id);
    setBookshelf(updated);
    if (typeof window !== 'undefined') {
      localStorage.setItem('bibliotheca_my_bookshelf', JSON.stringify(updated));
    }
    setToastMessage('Volume removed from your bookshelf.');
    setTimeout(() => setToastMessage(null), 2500);
  };

  const handleAddedToLibrary = (book: BookItem) => {
    if (!bookshelf.some((b) => b.id === book.id)) {
      setBookshelf((prev) => [...prev, book]);
    }
    setToastMessage(`"${book.title}" added to your personal bookshelf!`);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const handleRandomVolume = () => {
    const randomIndex = Math.floor(Math.random() * books.length);
    const chosen = books[randomIndex] || books[0];
    handleOpenPdf(chosen);
    setToastMessage(`Opening archival volume: "${chosen.title}" by ${chosen.author}`);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedCategory('All');
  };

  const scrollToTop = () => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Anime.js Staggered Shelf Entrance on Filter/Search updates
  useEffect(() => {
    if (typeof window !== 'undefined') {
      anime({
        targets: '.shelf-book-card',
        translateY: [20, 0],
        opacity: [0, 1],
        scale: [0.98, 1],
        delay: anime.stagger(30, { start: 10 }),
        duration: 450,
        easing: 'easeOutExpo',
      });
    }
  }, [selectedCategory, searchQuery, books]);

  return (
    <main
      id="main-content"
      className="overflow-x-hidden w-full max-w-full min-h-[100dvh] bg-[#090807] text-neutral-200 selection:bg-amber-400 selection:text-neutral-950 font-sans"
    >
      {/* Toast Alert */}
      {toastMessage && (
        <div className="fixed top-6 right-6 z-50 flex items-center gap-3 px-5 py-3 rounded-xl editorial-glass text-white shadow-2xl animate-in slide-in-from-top-4 duration-300 border border-neutral-800">
          <CheckCircle2 className="w-5 h-5 text-amber-400" />
          <span className="text-sm font-medium">{toastMessage}</span>
        </div>
      )}

      {/* Floating Island Navigation */}
      <header className="fixed top-3 sm:top-5 left-0 right-0 z-50 px-3 sm:px-6 pointer-events-none">
        <div className="max-w-6xl mx-auto h-14 sm:h-16 px-4 sm:px-6 flex items-center justify-between gap-3 sm:gap-4 rounded-full border border-neutral-800/80 bg-[#090807]/90 backdrop-blur-2xl shadow-2xl pointer-events-auto ring-1 ring-white/5">
          {/* Brand Mark */}
          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-gradient-to-tr from-amber-500 to-amber-300 flex items-center justify-center text-neutral-950 font-bold shadow-md shadow-amber-500/20">
              <Library className="w-4 h-4" />
            </div>
            <div className="flex items-baseline gap-1.5 sm:gap-2">
              <span className="font-serif font-semibold tracking-[0.14em] text-sm sm:text-base md:text-lg text-[#f4efe6]">
                BIBLIOTHECA <span className="font-mono font-medium text-amber-400 text-[10px] sm:text-xs tracking-widest px-1.5 py-0.5 rounded-full bg-amber-400/10 border border-amber-400/20">3D</span>
              </span>
              <span className="text-[10px] text-neutral-500 font-mono hidden lg:inline tracking-widest uppercase">
                1000s of Books
              </span>
            </div>
          </div>

          {/* Search Input with Live Open Library Query */}
          <div className="flex-1 max-w-xs sm:max-w-sm md:max-w-md hidden sm:flex items-center relative">
            <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3.5 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search 1,000s of books (Dune, Orwell, Kafka, Tolstoy...)"
              className="w-full pl-9 pr-8 py-1.5 sm:py-2 rounded-full bg-neutral-900/90 border border-neutral-800 text-xs sm:text-sm text-neutral-200 placeholder-neutral-500 focus:outline-none focus:border-amber-400/60 focus:ring-1 focus:ring-amber-400/30 transition-all font-sans"
            />
            {isSearching && (
              <div className="absolute right-8 w-2 h-2 rounded-full bg-amber-400 animate-ping" />
            )}
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 p-1 rounded-full text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors cursor-pointer"
                title="Clear search"
                aria-label="Clear search"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Quick Actions: My Bookshelf & Random Archival Volume */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {/* My Bookshelf Drawer Trigger */}
            <button
              onClick={() => setIsBookshelfOpen(true)}
              className="group inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-neutral-900 hover:bg-neutral-800 active:scale-95 text-neutral-300 hover:text-white border border-neutral-700/80 text-xs font-mono transition-all cursor-pointer shadow-sm"
              title="View your acquired personal library"
            >
              <Bookmark className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden md:inline">My Bookshelf</span>
              {bookshelf.length > 0 && (
                <span className="w-4 h-4 rounded-full bg-amber-400 text-neutral-950 font-bold text-[10px] flex items-center justify-center">
                  {bookshelf.length}
                </span>
              )}
            </button>

            {/* Random Volume Button */}
            <button
              onClick={handleRandomVolume}
              className="group inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-amber-400/15 hover:bg-amber-400/25 active:scale-95 text-amber-300 font-medium transition-all border border-amber-400/30 cursor-pointer text-xs"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden sm:inline">Random</span>
            </button>
          </div>
        </div>
      </header>

      {/* 1. HERO SHOWCASE: Unobstructed 3D BookShowcaseCarousel */}
      <div className="pt-8 sm:pt-10">
        <StorefrontHero
          books={books}
          selectedCategory={selectedCategory}
          onCategoryChange={setSelectedCategory}
          onOpenSample={handleOpenSample}
        />
      </div>

      {/* Literary Laurels Infinite Marquee */}
      <div className="w-full py-6 border-y border-neutral-800/80 bg-[#070605] overflow-hidden">
        <div className="animate-marquee whitespace-nowrap flex items-center gap-12 text-xs font-mono uppercase tracking-[0.25em] text-neutral-400">
          <span className="flex items-center gap-2.5">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
            1,000s of Authentic Editions to Read &amp; Buy
          </span>
          <span className="flex items-center gap-2.5">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
            Collector Clothbound &amp; Hardcover Volumes
          </span>
          <span className="flex items-center gap-2.5">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
            Nobel Prize &amp; Pulitzer Laureates
          </span>
          <span className="flex items-center gap-2.5">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
            Open Library Global Public Record
          </span>
          <span className="flex items-center gap-2.5">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
            High-Resolution Archival Scans
          </span>
          <span className="flex items-center gap-2.5">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
            Instant Interactive 3D Simulation
          </span>
        </div>
      </div>

      {/* 2. CURATED CATALOG & BROWSE */}
      <section id="catalog-section" className="max-w-7xl mx-auto px-4 sm:px-6 py-20 md:py-32">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
          <div>
            <div className="mb-3">
              <ArchivalFlourish label="OPEN ARCHIVE CANON • 1000s OF VOLUMES" />
            </div>
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-serif font-normal tracking-tight text-[#f4efe6]">
              Real Books to Buy &amp; Read
            </h2>
            <p className="text-sm text-neutral-400 mt-2 max-w-xl leading-relaxed font-sans font-normal">
              Acquire physical clothbound hardcovers, trade paperbacks, or read authentic full text in our interactive WebGL 3D book engine and high-res archival PDFs.
            </p>
          </div>

          {/* Category Filter Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 editorial-glass-subtle p-1.5 rounded-2xl border border-neutral-800 max-w-2xl">
            {categories.map((cat) => {
              const count = categoryCounts[cat] || 0;
              const isSelected = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer flex items-center gap-1.5 ${
                    isSelected
                      ? 'bg-amber-400 text-neutral-950 font-bold shadow-sm'
                      : 'text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  <span>{cat}</span>
                  {count > 0 && selectedCategory === 'All' && (
                    <span
                      className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                        isSelected
                          ? 'bg-neutral-950/20 text-neutral-950'
                          : 'bg-neutral-800 text-neutral-500'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Dynamic Search Feedback & Active Query Indicator */}
        {searchQuery && (
          <div className="mb-6 p-4 rounded-2xl editorial-glass-subtle flex items-center justify-between gap-4 border border-neutral-800">
            <div className="flex items-center gap-2 text-xs text-neutral-300">
              <span className="text-neutral-500 font-mono">Open Library Query:</span>
              <span className="px-2.5 py-1 rounded-lg bg-amber-400/20 text-amber-300 font-semibold font-mono text-xs">
                &ldquo;{searchQuery}&rdquo;
              </span>
              <span className="text-neutral-500">•</span>
              <span className="text-amber-400 font-semibold">{books.length} volumes found</span>
            </div>
            <button
              onClick={handleResetFilters}
              className="text-xs text-neutral-400 hover:text-amber-300 transition-colors flex items-center gap-1 cursor-pointer font-mono"
            >
              <X className="w-3.5 h-3.5" />
              Reset all
            </button>
          </div>
        )}

        {/* Empty State vs Book Shelf Cards */}
        {books.length === 0 ? (
          <div className="p-12 sm:p-16 rounded-3xl editorial-glass border border-dashed border-neutral-800 text-center max-w-xl mx-auto space-y-4 my-8">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center mx-auto">
              <Compass className="w-6 h-6" />
            </div>
            <h3 className="text-xl font-serif text-[#f4efe6]">
              No matching volumes located in archive
            </h3>
            <p className="text-xs text-neutral-400 leading-relaxed">
              We couldn&apos;t find any records matching &ldquo;{searchQuery}&rdquo;. Try another search term or browse our primary curated canon.
            </p>
            <button
              onClick={handleResetFilters}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-neutral-950 text-xs font-bold transition-all cursor-pointer shadow-md"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Search &amp; View All Books
            </button>
          </div>
        ) : (
          <>
            {/* Shelf Cards with Clean Archival Presentation */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {books.map((book) => (
                <div
                  key={book.id}
                  className="shelf-book-card group relative p-1 rounded-2xl bg-neutral-900/60 border border-neutral-800/80 hover:border-amber-400/40 transition-all duration-300 shadow-xl"
                >
                  <article className="h-full flex flex-col justify-between p-5 rounded-[calc(1rem-0.125rem)] bg-[#100f0d]">
                    <div>
                      <div className="flex gap-4">
                        {/* Book Thumbnail Cover */}
                        <div
                          onClick={() => handleOpenSample(book)}
                          className="relative w-24 h-36 shrink-0 rounded-lg overflow-hidden shadow-lg group-hover:scale-105 transition-transform duration-300 cursor-pointer bg-neutral-950 border border-neutral-800"
                        >
                          <img
                            src={book.coverUrl}
                            alt={book.title}
                            className="w-full h-full object-cover"
                            loading="lazy"
                          />
                          {/* Spine shading */}
                          <div className="absolute inset-y-0 left-0 w-1.5 bg-gradient-to-r from-black/60 via-white/10 to-transparent pointer-events-none" />
                        </div>

                        {/* Information */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1 mb-1">
                            <span className="text-[10px] font-medium text-amber-300/80 tracking-wider uppercase font-mono">
                              {book.genre}
                            </span>
                            <div className="flex items-center gap-1 text-[11px] font-mono text-amber-400 font-semibold">
                              <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                              <span>{book.rating.toFixed(1)}</span>
                            </div>
                          </div>

                          <h3 className="font-serif font-normal text-[#f4efe6] text-lg leading-snug line-clamp-1 group-hover:text-amber-200 transition-colors">
                            {book.title}
                          </h3>
                          <p className="text-xs text-neutral-400 mt-0.5 font-normal">
                            by {book.author}
                          </p>

                          {/* Publisher & Pages */}
                          <div className="mt-2 text-[11px] text-neutral-500 font-mono space-y-0.5">
                            <div className="truncate">{book.publisher || 'Open Library Press'}</div>
                            <div className="text-neutral-400">
                              {book.pages ? `${book.pages} pages` : 'Archival Edition'}
                            </div>
                          </div>

                          {/* Price Tag & Stock */}
                          <div className="mt-2.5 flex items-center justify-between">
                            <span className="font-mono text-sm font-bold text-amber-400">
                              ${book.price.toFixed(2)} USD
                            </span>
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                              In Stock
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Brief description blurb */}
                      {book.description && (
                        <p className="mt-3 text-xs text-neutral-400/90 line-clamp-2 leading-relaxed">
                          {book.description}
                        </p>
                      )}
                    </div>

                    {/* Actions: Buy Volume + Dual Reading Formats */}
                    <div className="mt-5 pt-3.5 border-t border-neutral-800/80 space-y-2">
                      {/* Primary Buy Action */}
                      <button
                        onClick={() => handleOpenPurchase(book)}
                        className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-gradient-to-r from-amber-500/20 to-amber-400/20 hover:from-amber-500/30 hover:to-amber-400/30 active:scale-[0.99] text-amber-300 text-xs font-bold transition-all border border-amber-400/30 cursor-pointer shadow-sm"
                        title="Acquire this real book in clothbound, hardcover, or digital format"
                      >
                        <ShoppingBag className="w-3.5 h-3.5 text-amber-400" />
                        <span>Buy Volume &bull; ${book.price.toFixed(2)}</span>
                      </button>

                      {/* Reading formats */}
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleOpen3DVolume(book)}
                          className="group/btn flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl bg-neutral-900 hover:bg-neutral-800 active:scale-95 text-neutral-200 text-xs font-medium transition-all cursor-pointer border border-neutral-800"
                          title="Read in interactive 3D physical book"
                        >
                          <BookOpen className="w-3 h-3 text-amber-400" />
                          <span>Read 3D</span>
                        </button>
                        <button
                          onClick={() => handleOpenPdf(book)}
                          className="group/btn flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl bg-neutral-900 hover:bg-neutral-800 active:scale-95 text-neutral-300 text-xs font-medium transition-all cursor-pointer border border-neutral-800"
                          title="Read in PDF document format"
                        >
                          <FileText className="w-3 h-3 text-red-400" />
                          <span>Read PDF</span>
                        </button>
                      </div>
                    </div>
                  </article>
                </div>
              ))}
            </div>

            {/* Load More Volumes (Infinite Pagination Engine) */}
            <div className="mt-14 text-center space-y-3">
              <div className="text-xs font-mono text-neutral-500">
                Displaying {books.length} volumes from global archive
              </div>
              <button
                onClick={handleLoadMore}
                disabled={isLoadingMore}
                className="inline-flex items-center gap-2.5 px-7 py-3 rounded-full bg-neutral-900 hover:bg-neutral-800 active:scale-95 text-neutral-200 hover:text-white text-xs font-semibold transition-all border border-neutral-700/80 cursor-pointer shadow-xl disabled:opacity-50"
              >
                {isLoadingMore ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-amber-400 border-t-transparent rounded-full animate-spin" />
                    <span>Fetching more volumes from Open Library...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    <span>Load 24 More Real Books</span>
                  </>
                )}
              </button>
            </div>
          </>
        )}
      </section>

      {/* 3. PHYSICAL ARCHIVE & TYPOGRAPHIC EXCELLENCE BENTO */}
      <section className="border-t border-neutral-800/80 bg-[#0e0d0b] py-24 md:py-36">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="mb-12 max-w-3xl">
            <span className="text-xs font-mono text-amber-400 tracking-wider uppercase mb-2 block">
              Digital Preservation Craft
            </span>
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-serif font-normal tracking-tight text-[#f4efe6]">
              The Craft of Physical Books in Digital Form
            </h2>
            <p className="text-sm text-neutral-400 mt-2.5 max-w-xl leading-relaxed">
              Every detail is calibrated to convey the tangible weight, cloth weave, and unhurried quiet of a reading room.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
            {/* Card 1: 3D Hardcover Physics */}
            <div className="md:col-span-8 p-6 sm:p-8 rounded-3xl bg-[#12110e] border border-neutral-800/80 shadow-2xl flex flex-col justify-between">
              <div>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-300 border border-amber-500/25 mb-4">
                  <BookMarked className="w-3.5 h-3.5 text-amber-400" />
                  WebGL Physics &amp; Texture Engine
                </div>
                <h3 className="text-2xl sm:text-3xl font-serif font-normal text-[#f4efe6] tracking-tight leading-tight">
                  Beveled cloth boards, textured spines &amp; paper edges
                </h3>
                <p className="text-neutral-400 text-sm mt-3 max-w-xl leading-relaxed">
                  Unlike flat digital carousels, our renderer computes actual physical geometries: rounded cylinder spines, foil embossing, cloth micro-roughness, and thousands of paper edge striations that respond dynamically to lighting.
                </p>
              </div>

              <div className="mt-8 pt-6 border-t border-neutral-800/80 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs font-mono">
                <div className="p-3 rounded-xl bg-neutral-950/80 border border-neutral-800">
                  <span className="text-amber-400 block text-[10px]">CYLINDER GEOMETRY</span>
                  <span className="text-neutral-200 mt-1 block">Curved Book Spines</span>
                </div>
                <div className="p-3 rounded-xl bg-neutral-950/80 border border-neutral-800">
                  <span className="text-amber-400 block text-[10px]">PROCEDURAL CANVASES</span>
                  <span className="text-neutral-200 mt-1 block">Foil Stamping</span>
                </div>
                <div className="p-3 rounded-xl bg-neutral-950/80 border border-neutral-800">
                  <span className="text-amber-400 block text-[10px]">SPRING DYNAMICS</span>
                  <span className="text-neutral-200 mt-1 block">Fluid Coverflow</span>
                </div>
              </div>
            </div>

            {/* Card 2: Open Library Global Public Access */}
            <div className="md:col-span-4 p-6 sm:p-8 rounded-3xl bg-[#12110e] border border-neutral-800/80 shadow-xl flex flex-col justify-between">
              <div>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-300 border border-amber-500/25 mb-4">
                  <Library className="w-3.5 h-3.5 text-amber-400" />
                  Universal Access
                </div>
                <h3 className="font-serif font-normal text-[#f4efe6] text-xl">
                  Open Library Digital Repository
                </h3>
                <p className="text-xs text-neutral-400 mt-3 leading-relaxed">
                  Direct connection with the global public registry of literature, providing verified archival covers, original edition dates, and thousands of real books for study and purchase.
                </p>
              </div>

              <div className="mt-6 pt-4 border-t border-neutral-800/80 text-[11px] font-mono text-neutral-500">
                Millions of titles freely cataloged for humankind.
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4. REMOTION KINETIC MOTION SHOWCASE */}
      <KineticBookTrailer onOpenSample={handleOpenSample} />

      {/* 5. GSAP READING EXPERIENCE */}
      <GSAPReadingExperience
        books={books}
        onOpenSample={handleOpenSample}
      />

      {/* 6. LITERARY INVITATION SECTION */}
      <section className="py-24 md:py-36 px-4 sm:px-6 bg-[#070605] border-b border-neutral-800/80 relative overflow-hidden">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[250px] bg-amber-500/5 blur-[160px] pointer-events-none rounded-full" />
        <div className="max-w-3xl mx-auto text-center space-y-6 relative z-10">
          <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-mono uppercase tracking-widest bg-amber-500/10 text-amber-300 border border-amber-500/25">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            Human Cultural Heritage
          </span>
          <h2 className="text-3xl sm:text-5xl font-serif font-normal text-[#f4efe6] tracking-tight leading-tight text-balance">
            Explore 1,000s of humanity&apos;s greatest stories.
          </h2>
          <p className="text-neutral-400 text-sm sm:text-base max-w-lg mx-auto leading-relaxed">
            From the desert sands of Arrakis to Victorian London and philosophical treatises, acquire and read real books in 3D.
          </p>

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              onClick={() => handleOpenSample(books[0] || REAL_CURATED_BOOKS[0])}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3 rounded-full bg-amber-400 hover:bg-amber-300 active:scale-95 text-neutral-950 font-bold text-sm shadow-xl shadow-amber-500/15 transition-all cursor-pointer"
            >
              <BookOpen className="w-4 h-4 fill-neutral-950" />
              <span>Read Featured Volume</span>
            </button>
            <button
              onClick={handleRandomVolume}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-neutral-900 hover:bg-neutral-800 text-neutral-200 font-semibold text-sm transition-all cursor-pointer border border-neutral-700/60"
            >
              <Sparkles className="w-4 h-4 text-amber-400" />
              <span>Random Archival Book</span>
            </button>
          </div>
        </div>
      </section>

      {/* Editorial Footer */}
      <footer className="py-14 border-t border-neutral-800/80 bg-[#060504] text-neutral-400 text-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8 pb-10 border-b border-neutral-800/60">
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-amber-400 flex items-center justify-center text-neutral-950 font-bold">
                  <Library className="w-3.5 h-3.5" />
                </div>
                <span className="font-serif font-bold text-sm text-[#f4efe6]">
                  BIBLIOTHECA 3D
                </span>
              </div>
              <p className="text-neutral-500 text-xs leading-relaxed max-w-xs font-sans">
                Interactive three-dimensional book archive honoring historical bindings, physical paper textures, and open library preservation.
              </p>
            </div>

            <div>
              <h4 className="font-mono text-[11px] uppercase tracking-wider text-neutral-300 mb-3 font-semibold">
                Archival Genres
              </h4>
              <ul className="space-y-2 text-neutral-400">
                <li onClick={() => setSelectedCategory('Sci-Fi')} className="hover:text-amber-300 transition-colors cursor-pointer">Science Fiction</li>
                <li onClick={() => setSelectedCategory('Classic Literature')} className="hover:text-amber-300 transition-colors cursor-pointer">Classic Literature</li>
                <li onClick={() => setSelectedCategory('Philosophy')} className="hover:text-amber-300 transition-colors cursor-pointer">Philosophy &amp; Ethics</li>
                <li onClick={() => setSelectedCategory('Mystery')} className="hover:text-amber-300 transition-colors cursor-pointer">Mystery &amp; Detective</li>
              </ul>
            </div>

            <div>
              <h4 className="font-mono text-[11px] uppercase tracking-wider text-neutral-300 mb-3 font-semibold">
                Open Library Sources
              </h4>
              <ul className="space-y-2 text-neutral-400">
                <li className="hover:text-neutral-300 transition-colors cursor-pointer">Internet Archive Texts</li>
                <li className="hover:text-neutral-300 transition-colors cursor-pointer">Project Gutenberg Editions</li>
                <li className="hover:text-neutral-300 transition-colors cursor-pointer">Library of Congress Records</li>
                <li className="hover:text-neutral-300 transition-colors cursor-pointer">Bookshop.org Independent Booksellers</li>
              </ul>
            </div>

            <div>
              <h4 className="font-mono text-[11px] uppercase tracking-wider text-neutral-300 mb-3 font-semibold">
                Archival Technology
              </h4>
              <p className="text-neutral-500 text-xs leading-relaxed mb-3">
                Built with Three.js, React Three Fiber, Web Audio API, and Open Library REST APIs.
              </p>
              <button
                onClick={scrollToTop}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg editorial-glass-subtle hover:bg-neutral-800 text-neutral-300 text-xs transition-all cursor-pointer border border-neutral-800"
              >
                <ArrowUp className="w-3.5 h-3.5 text-amber-400" />
                Return to top
              </button>
            </div>
          </div>

          <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-neutral-500">
            <p>&copy; 2026 Bibliotheca 3D. Open Library public domain editions and masterworks.</p>
            <div className="flex items-center gap-6">
              <span className="hover:text-neutral-300 transition-colors cursor-pointer">Open Library API</span>
              <span className="hover:text-neutral-300 transition-colors cursor-pointer">Archival Ethics</span>
              <span className="hover:text-neutral-300 transition-colors cursor-pointer">WebGL Shader Specs</span>
            </div>
          </div>
        </div>
      </footer>

      {/* Global PDF Document Reader */}
      <PdfDocumentReader
        book={pdfBook}
        isOpen={isPdfOpen}
        onClose={() => setIsPdfOpen(false)}
        onSwitchTo3D={handleOpen3DVolume}
      />

      {/* Global Sample Reader Modal */}
      <InstantSampleReader
        book={sampleBook}
        isOpen={isSampleOpen}
        onClose={() => setIsSampleOpen(false)}
        onSwitchTo3D={handleOpen3DVolume}
        onSwitchToPdf={handleOpenPdf}
        onBuy={(b) => handleOpenPurchase(b)}
      />

      {/* Real Book Purchase Modal */}
      <BookPurchaseModal
        book={purchaseBook}
        isOpen={isPurchaseOpen}
        onClose={() => setIsPurchaseOpen(false)}
        onRead3D={handleOpen3DVolume}
        onReadPdf={handleOpenPdf}
        onAddedToLibrary={handleAddedToLibrary}
      />

      {/* Personal Bookshelf Drawer */}
      <PersonalBookshelfDrawer
        isOpen={isBookshelfOpen}
        onClose={() => setIsBookshelfOpen(false)}
        bookshelf={bookshelf}
        onRemoveFromShelf={handleRemoveFromBookshelf}
        onRead3D={handleOpen3DVolume}
        onReadPdf={handleOpenPdf}
      />
    </main>
  );
}
