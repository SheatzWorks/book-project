'use client';
import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Canvas } from '@react-three/fiber';
import { BookOpen, FileText, Play, Pause, Volume2, List, Search, X, ChevronLeft, ChevronRight } from 'lucide-react';
import type { BookItem } from '@/types/book';
import { resolveBook } from '@/lib/reader/resolveBook';
import { useGutenbergPages } from '@/lib/useGutenbergPages';
import { OpenBook3D } from '@/components/books/OpenBook3D';
import { usePageAudio } from '@/lib/reader/usePageAudio';
import { usePageSummary } from '@/lib/reader/usePageSummary';
import { saveReadingPosition } from '@/lib/readingProgress';

export default function ReaderShell({ id }: { id: string }) {
  const [book, setBook] = useState<BookItem | null>(null);
  const [mode, setMode] = useState<'3d' | 'pdf'>('3d');
  const [page, setPage] = useState(0);
  const [showSummary, setShowSummary] = useState(true);
  const [showContents, setShowContents] = useState(false);
  const [query, setQuery] = useState('');
  const [speed, setSpeed] = useState(1);
  useEffect(() => {
    resolveBook(id).then(setBook);
  }, [id]);
  const { pages, realPending } = useGutenbergPages(book);
  const total = pages.length;
  const audio = usePageAudio(pages, page, setPage, 'expr-voice-3-f', speed);
  const summary = usePageSummary(pages, page, book?.title ?? '');
  useEffect(() => {
    if (book) saveReadingPosition(book.id, page);
  }, [book, page]);
  const chapters = useMemo(() => pages.map((p, i) => ({ i, heading: p.chapterHeading })).filter((c) => c.heading), [pages]);
  const matches = useMemo(() => query ? pages.map((p, i) => ({ i, hit: p.paragraphs.join(' ').toLowerCase().includes(query.toLowerCase()) })).filter((m) => m.hit) : [], [pages, query]);
  if (!book) return <div className="min-h-screen grid place-items-center bg-[#f7f2e7] text-[#2e261a]">Loading…</div>;
  const left = pages[page], right = pages[page + 1];
  return (
    <div className="fixed inset-0 flex flex-col bg-[#f7f2e7] text-[#241c10]">
      {/* top bar */}
      <header className="flex items-center gap-3 px-4 h-14 border-b border-[#e3d8c1] bg-[#fbf7ec] shrink-0">
        <Link href="/" className="p-2 rounded-lg hover:bg-[#efe6d2]" aria-label="Back"><ChevronLeft className="w-5 h-5" /></Link>
        <div className="min-w-0 flex-1"><h1 className="font-serif truncate text-lg">{book.title}</h1><p className="text-xs opacity-70 truncate">{book.author}</p></div>
        <div className="flex rounded-full border border-[#d8cbb0] p-0.5 text-xs">
          <button onClick={() => setMode('3d')} className={`px-3 py-1 rounded-full flex items-center gap-1 ${mode === '3d' ? 'bg-amber-500 text-white' : ''}`}><BookOpen className="w-3.5 h-3.5" />3D</button>
          <button onClick={() => setMode('pdf')} className={`px-3 py-1 rounded-full flex items-center gap-1 ${mode === 'pdf' ? 'bg-amber-500 text-white' : ''}`}><FileText className="w-3.5 h-3.5" />PDF</button>
        </div>
        <button onClick={() => setShowSummary(s => !s)} className="px-3 py-1.5 rounded-full border border-[#d8cbb0] text-xs">Summary</button>
      </header>
      <div className="flex-1 flex min-h-0">
        {/* reading area fills the page */}
        <main className="flex-1 relative min-w-0">
          {mode === '3d' ? (
            <Canvas dpr={[1, 1.75]} camera={{ position: [0, 0, 3.4], fov: 50 }} gl={{ alpha: true, antialias: true }} style={{ background: 'transparent' }}>
              <ambientLight intensity={1.2} />
              <directionalLight position={[2, 3, 4]} intensity={1.4} />
              <OpenBook3D book={book} onClose={() => {}} soundEnabled={false} spreadNav={{ dir: 0, nonce: page }} />
            </Canvas>
          ) : (
            <div className="h-full overflow-auto flex items-start justify-center gap-6 p-8">
              {[left, right].map((p, k) => p && (
                <article key={k} className="w-[520px] min-h-[760px] bg-[#fbf9f4] border border-[#e5decb] shadow-xl p-10 text-[#1c1917]">
                  {p.chapterHeading && <h2 className="font-serif text-2xl text-center mb-6">{p.chapterHeading}</h2>}
                  {p.paragraphs.map((t, i) => <p key={i} className="font-serif text-[17px] leading-[1.8] mb-4 text-justify">{t}</p>)}
                </article>
              ))}
            </div>
          )}
          {realPending && <div className="absolute inset-0 grid place-items-center bg-[#f7f2e7]/70">Loading full text…</div>}
        </main>
        {/* clean scrollable side summary */}
        {showSummary && (
          <aside className="w-[340px] shrink-0 border-l border-[#e3d8c1] bg-[#fbf7ec] flex flex-col">
            <div className="px-4 h-12 flex items-center justify-between border-b border-[#e3d8c1]">
              <span className="font-serif">Summary · page {page + 1}</span>
              <button onClick={() => setShowSummary(false)} aria-label="Close summary"><X className="w-4 h-4" /></button>
            </div>
            <div className="flex-1 overflow-y-auto px-4 py-4 text-sm leading-relaxed">
              {summary.busy && !summary.text ? <p className="opacity-60">Writing…</p> : <p>{summary.text}</p>}
            </div>
          </aside>
        )}
      </div>
      {/* clean bottom toolbar: playback + contents + search */}
      <footer className="h-16 shrink-0 border-t border-[#e3d8c1] bg-[#fbf7ec] flex items-center gap-3 px-4">
        <button onClick={audio.toggle} className="p-3 rounded-full bg-amber-500 text-white" aria-label={audio.playing ? 'Pause' : 'Listen'}>
          {audio.playing ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
        </button>
        <Volume2 className="w-4 h-4 opacity-70" />
        <input type="range" min={0.5} max={2} step={0.05} value={speed} onChange={(e) => setSpeed(parseFloat(e.target.value))} className="w-28 accent-amber-600" aria-label="Speed" />
        <button onClick={() => setPage(p => Math.max(0, p - 2))} className="p-2 rounded-lg hover:bg-[#efe6d2]" aria-label="Previous"><ChevronLeft className="w-5 h-5" /></button>
        <span className="text-xs font-mono w-24 text-center">{page + 1}–{Math.min(page + 2, total)} / {total}</span>
        <button onClick={() => setPage(p => Math.min(total - 1, p + 2))} className="p-2 rounded-lg hover:bg-[#efe6d2]" aria-label="Next"><ChevronRight className="w-5 h-5" /></button>
        <button onClick={() => setShowContents(s => !s)} className="p-2 rounded-lg hover:bg-[#efe6d2]" aria-label="Contents"><List className="w-5 h-5" /></button>
        <div className="relative ml-auto">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-60" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search in book" className="pl-9 pr-3 py-2 rounded-full border border-[#d8cbb0] bg-white text-sm w-56" />
        </div>
      </footer>
      {showContents && (
        <div className="absolute bottom-16 left-4 w-72 max-h-[50vh] overflow-y-auto bg-[#fbf7ec] border border-[#e3d8c1] rounded-xl shadow-2xl p-2">
          {(query ? matches.map(m => ({ i: m.i, heading: `Page ${m.i + 1}` })) : chapters).map((c) => (
            <button key={c.i} onClick={() => { setPage(c.i); setShowContents(false); }} className="block w-full text-left px-3 py-2 rounded-lg hover:bg-[#efe6d2] text-sm truncate">{c.heading}</button>
          ))}
        </div>
      )}
    </div>
  );
}
