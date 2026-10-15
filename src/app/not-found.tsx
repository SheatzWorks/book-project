'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BookOpen, ArrowLeft, Home } from 'lucide-react';

export default function NotFound() {
  const router = useRouter();
  const [countdown, setCountdown] = useState(5);

  useEffect(() => {
    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          router.push('/');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [router]);

  return (
    <main className="min-h-screen w-full bg-[#14110c] text-[#f4efe6] flex flex-col items-center justify-center p-6 relative overflow-hidden font-sans">
      {/* Background ambient lighting */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[350px] bg-amber-500/10 blur-[160px] pointer-events-none rounded-full" />

      <div className="relative z-10 max-w-lg w-full text-center space-y-6">
        {/* Archival Icon */}
        <div className="anim-hero-in w-16 h-16 mx-auto rounded-3xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-300 shadow-xl shadow-amber-500/10">
          <BookOpen className="w-8 h-8" />
        </div>

        {/* 404 Headline */}
        <div className="space-y-2 anim-hero-in" style={{ animationDelay: '100ms' }}>
          <span className="font-mono text-xs text-amber-400 tracking-[0.25em] uppercase block">
            Folio Not Located in Archive
          </span>
          <h1 className="text-4xl sm:text-5xl font-serif font-normal text-[#f4efe6] tracking-tight">
            Volume Unindexed
          </h1>
          <p className="text-sm text-neutral-400 max-w-md mx-auto leading-relaxed">
            The page or manuscript you requested could not be found. Redirecting you to the main collection in{' '}
            <span className="font-mono text-amber-300 font-bold">{countdown}s</span>...
          </p>
        </div>

        {/* CTA Actions */}
        <div
          className="anim-hero-in flex flex-col sm:flex-row items-center justify-center gap-3 pt-2"
          style={{ animationDelay: '200ms' }}
        >
          <Link
            href="/"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-amber-400 hover:bg-amber-300 text-neutral-950 font-bold text-xs tracking-wide transition-all shadow-lg shadow-amber-500/20 active:scale-95 cursor-pointer"
          >
            <Home className="w-4 h-4" />
            <span>Return to Storefront</span>
          </Link>
          <button
            onClick={() => router.back()}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-neutral-900 hover:bg-neutral-800 text-neutral-200 border border-neutral-800 text-xs font-semibold transition-all active:scale-95 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Previous Page</span>
          </button>
        </div>
      </div>
    </main>
  );
}
