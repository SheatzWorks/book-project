'use client';

import React, { useState } from 'react';
import { BookItem } from '@/types/book';
import {
  X,
  ShoppingBag,
  ExternalLink,
  CheckCircle2,
  BookOpen,
  FileText,
  ShieldCheck,
  Truck,
  Sparkles,
  CreditCard,
  Bookmark,
} from 'lucide-react';

interface BookPurchaseModalProps {
  book: BookItem | null;
  isOpen: boolean;
  onClose: () => void;
  onRead3D: (book: BookItem) => void;
  onReadPdf: (book: BookItem) => void;
  onAddedToLibrary?: (book: BookItem) => void;
}

export function BookPurchaseModal({
  book,
  isOpen,
  onClose,
  onRead3D,
  onReadPdf,
  onAddedToLibrary,
}: BookPurchaseModalProps) {
  const [selectedFormat, setSelectedFormat] = useState<
    'Collector Clothbound' | 'Hardcover' | 'Paperback' | 'Digital 3D Edition'
  >('Collector Clothbound');
  const [isPurchased, setIsPurchased] = useState(false);

  if (!isOpen || !book) return null;

  const priceMap = {
    'Collector Clothbound': (book.price * 1.5).toFixed(2),
    Hardcover: (book.price * 1.25).toFixed(2),
    Paperback: book.price.toFixed(2),
    'Digital 3D Edition': (book.price * 0.65).toFixed(2),
  };

  const handleSimulatePurchase = () => {
    setIsPurchased(true);
    // Save to localStorage
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('bibliotheca_my_bookshelf');
        const list: BookItem[] = stored ? JSON.parse(stored) : [];
        if (!list.some((b) => b.id === book.id)) {
          list.push(book);
          localStorage.setItem('bibliotheca_my_bookshelf', JSON.stringify(list));
        }
      } catch (e) {
        console.error('Failed to save to bookshelf:', e);
      }
    }
    if (onAddedToLibrary) {
      onAddedToLibrary(book);
    }
  };

  const currentPrice = priceMap[selectedFormat];
  const externalBuyUrl =
    book.buyUrl ||
    `https://bookshop.org/search?keywords=${encodeURIComponent(book.title + ' ' + book.author)}`;
  const amazonUrl = `https://www.amazon.com/s?k=${encodeURIComponent(book.title + ' ' + book.author)}&i=stripbooks`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl rounded-3xl bg-[#12110e] border border-neutral-800 text-neutral-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header bar */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-800/80 bg-neutral-950/60">
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-amber-400">
            <ShoppingBag className="w-4 h-4" />
            <span>Bibliotheca Archival Order</span>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors cursor-pointer"
            aria-label="Close purchase modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal content body */}
        <div className="p-6 overflow-y-auto space-y-6">
          {isPurchased ? (
            /* Purchase Success State */
            <div className="text-center py-8 space-y-4">
              <div className="w-16 h-16 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <h3 className="text-2xl font-serif font-normal text-[#f4efe6]">
                Volume Added to Your Personal Bookshelf
              </h3>
              <p className="text-xs text-neutral-400 max-w-md mx-auto leading-relaxed">
                Thank you for acquiring <span className="text-amber-300 font-semibold">&ldquo;{book.title}&rdquo;</span> in{' '}
                <span className="text-neutral-200 font-medium">{selectedFormat}</span>. Your archival copy is now ready to read anytime in full 3D simulation or high-resolution PDF.
              </p>

              <div className="pt-4 flex flex-col sm:flex-row items-center justify-center gap-3">
                <button
                  onClick={() => {
                    onClose();
                    onRead3D(book);
                  }}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-neutral-950 text-xs font-bold transition-all cursor-pointer shadow-lg"
                >
                  <BookOpen className="w-4 h-4" />
                  <span>Open 3D Reader</span>
                </button>
                <button
                  onClick={() => {
                    onClose();
                    onReadPdf(book);
                  }}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-xs font-semibold transition-all cursor-pointer border border-neutral-700"
                >
                  <FileText className="w-4 h-4 text-red-400" />
                  <span>Open Archival PDF</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Book Details Summary */}
              <div className="flex gap-5 items-start">
                <div className="relative w-28 h-40 shrink-0 rounded-xl overflow-hidden shadow-2xl bg-neutral-950 border border-neutral-800">
                  <img
                    src={book.coverUrl}
                    alt={book.title}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-y-0 left-0 w-2 bg-gradient-to-r from-black/60 to-transparent" />
                </div>

                <div className="flex-1 min-w-0 space-y-1.5">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-amber-400">
                    {book.genre} • {book.publishedYear || 'Classical Canon'}
                  </span>
                  <h2 className="text-xl sm:text-2xl font-serif font-normal text-[#f4efe6] leading-tight">
                    {book.title}
                  </h2>
                  <p className="text-xs text-neutral-400">by {book.author}</p>
                  <div className="flex items-center gap-3 pt-1 text-[11px] font-mono text-neutral-500">
                    <span>{book.pages ? `${book.pages} pages` : 'Archival Edition'}</span>
                    <span>•</span>
                    <span className="truncate">{book.publisher || 'Open Library Press'}</span>
                  </div>
                  {book.isbn && (
                    <div className="text-[10px] font-mono text-neutral-500">
                      ISBN: <span className="text-neutral-400">{book.isbn}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Format Selection Grid */}
              <div className="space-y-2.5">
                <label className="text-xs font-mono uppercase tracking-wider text-neutral-400 block">
                  Select Format &amp; Binding
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {[
                    {
                      format: 'Collector Clothbound' as const,
                      desc: 'Gold-foil embossed cover, ribbon marker & slipcase',
                      badge: 'Archival Choice',
                    },
                    {
                      format: 'Hardcover' as const,
                      desc: 'Acid-free paper, reinforced Smyth-sewn binding',
                    },
                    {
                      format: 'Paperback' as const,
                      desc: 'Lightweight trade edition for everyday study',
                    },
                    {
                      format: 'Digital 3D Edition' as const,
                      desc: 'Instant interactive 3D volume + full PDF access',
                      badge: 'Instant Access',
                    },
                  ].map((item) => {
                    const isSelected = selectedFormat === item.format;
                    return (
                      <div
                        key={item.format}
                        onClick={() => setSelectedFormat(item.format)}
                        className={`p-3 rounded-2xl border text-left cursor-pointer transition-all ${
                          isSelected
                            ? 'bg-amber-500/10 border-amber-400 text-neutral-100 shadow-sm'
                            : 'bg-neutral-900/50 border-neutral-800 text-neutral-400 hover:border-neutral-700 hover:text-neutral-300'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-xs font-semibold text-[#f4efe6]">
                            {item.format}
                          </span>
                          <span className="text-xs font-mono font-bold text-amber-400">
                            ${priceMap[item.format]}
                          </span>
                        </div>
                        <p className="text-[11px] text-neutral-500 line-clamp-1">
                          {item.desc}
                        </p>
                        {item.badge && (
                          <span className="inline-block mt-1 text-[9px] font-mono px-1.5 py-0.2 rounded bg-amber-400/20 text-amber-300 font-medium">
                            {item.badge}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Guarantees */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3 rounded-xl bg-neutral-950/60 border border-neutral-800/80 text-[11px] text-neutral-400">
                <div className="flex items-center gap-2">
                  <Truck className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>Fast Global Courier Delivery</span>
                </div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>Archival Grade Preservation</span>
                </div>
                <div className="flex items-center gap-2">
                  <Bookmark className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>Lifetime 3D &amp; PDF Access</span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="pt-2 space-y-2.5">
                <button
                  onClick={handleSimulatePurchase}
                  className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 active:scale-[0.99] text-neutral-950 text-xs font-bold transition-all cursor-pointer shadow-xl shadow-amber-500/10 flex items-center justify-center gap-2"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>
                    Acquire Volume &bull; ${currentPrice} USD
                  </span>
                </button>

                <div className="flex items-center justify-center gap-4 text-xs font-mono text-neutral-400 pt-1">
                  <span>Or order directly from:</span>
                  <a
                    href={externalBuyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-amber-300 hover:underline"
                  >
                    <span>Bookshop.org</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <span>&bull;</span>
                  <a
                    href={amazonUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-amber-300 hover:underline"
                  >
                    <span>Amazon Books</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
