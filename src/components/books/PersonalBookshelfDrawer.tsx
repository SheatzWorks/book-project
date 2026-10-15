'use client';

import React, { useRef } from 'react';
import { BookItem } from '@/types/book';
import { proceduralCover } from '@/lib/uniqueCover';
import {
  useModalTransition,
  useScrollLock,
  useEscapeKey,
  useFocusTrap,
} from '@/lib/ui-hooks';
import { X, BookOpen, FileText, Trash2, Library, Sparkles } from 'lucide-react';

interface PersonalBookshelfDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  bookshelf: BookItem[];
  onRemoveFromShelf: (id: string) => void;
  onRead3D: (book: BookItem) => void;
  onReadPdf: (book: BookItem) => void;
}

export function PersonalBookshelfDrawer({
  isOpen,
  onClose,
  bookshelf,
  onRemoveFromShelf,
  onRead3D,
  onReadPdf,
}: PersonalBookshelfDrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  // Slide-in/out lifecycle with scroll lock, Escape, and focus containment.
  const { mounted, visible } = useModalTransition(isOpen);
  useScrollLock(mounted);
  useEscapeKey(mounted, onClose);
  useFocusTrap(panelRef, mounted);

  if (!mounted) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="My personal bookshelf"
      className={`fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm ${
        visible ? 'anim-fade-in' : 'anim-fade-out'
      }`}
      onClick={onClose}
    >
      <div
        ref={panelRef}
        className={`w-full max-w-md h-full bg-[#1b1611] border-l border-neutral-800 text-neutral-200 shadow-2xl flex flex-col ${
          visible ? 'anim-panel-in' : 'anim-panel-out'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-neutral-800 bg-neutral-950/80">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center">
              <Library className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-serif text-base text-[#f4efe6]">My Personal Bookshelf</h3>
              <p className="text-[11px] font-mono text-neutral-400">
                {bookshelf.length} {bookshelf.length === 1 ? 'Volume' : 'Volumes'} Acquired
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors cursor-pointer"
            aria-label="Close bookshelf"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Books list */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {bookshelf.length === 0 ? (
            <div className="text-center py-16 px-4 space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-neutral-900 border border-neutral-800 text-neutral-500 flex items-center justify-center mx-auto">
                <BookOpen className="w-6 h-6" />
              </div>
              <h4 className="font-serif text-lg text-neutral-300">Your Bookshelf is Empty</h4>
              <p className="text-xs text-neutral-500 max-w-xs mx-auto leading-relaxed">
                Browse the catalog and save volumes to your private reading room — every public-domain edition reads in full.
              </p>
            </div>
          ) : (
            bookshelf.map((book) => (
              <div
                key={book.id}
                className="p-3.5 rounded-2xl bg-neutral-900/60 border border-neutral-800/80 hover:border-amber-400/30 transition-all flex gap-3.5 items-center"
              >
                <img
                  src={book.coverUrl}
                  alt={`Cover of ${book.title}`}
                  loading="lazy"
                  decoding="async"
                  onError={(e) => {
                    const img = e.currentTarget;
                    if (img.dataset.coverFallback === '1') {
                      img.style.display = 'none';
                      return;
                    }
                    img.dataset.coverFallback = '1';
                    img.src = proceduralCover(book.title, book.author, book.genre, book.id);
                  }}
                  className="w-14 h-20 object-cover rounded-lg bg-neutral-950 border border-neutral-800 shrink-0 shadow-md"
                />

                <div className="flex-1 min-w-0">
                  <span className="text-[10px] font-mono uppercase text-amber-400">
                    {book.genre}
                  </span>
                  <h4 className="font-serif text-sm text-[#f4efe6] truncate leading-tight mt-0.5">
                    {book.title}
                  </h4>
                  <p className="text-[11px] text-neutral-400 truncate">by {book.author}</p>

                  <div className="flex items-center gap-2 mt-2">
                    <button
                      onClick={() => {
                        onClose();
                        onRead3D(book);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 text-amber-300 text-[11px] font-semibold flex items-center gap-1 transition-all cursor-pointer border border-amber-400/30"
                    >
                      <BookOpen className="w-3 h-3" />
                      <span>3D</span>
                    </button>
                    <button
                      onClick={() => {
                        onClose();
                        onReadPdf(book);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-[11px] font-medium flex items-center gap-1 transition-all cursor-pointer border border-neutral-700"
                    >
                      <FileText className="w-3 h-3 text-red-400" />
                      <span>PDF</span>
                    </button>
                    <button
                      onClick={() => onRemoveFromShelf(book.id)}
                      className="p-1 rounded text-neutral-500 hover:text-red-400 transition-colors ml-auto cursor-pointer"
                      title="Remove from bookshelf"
                      aria-label={`Remove ${book.title} from bookshelf`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer info */}
        <div className="p-4 border-t border-neutral-800/80 bg-neutral-950/60 text-[11px] font-mono text-neutral-500 text-center flex items-center justify-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-amber-400" />
          <span>All acquired books remain permanently saved for offline study</span>
        </div>
      </div>
    </div>
  );
}
