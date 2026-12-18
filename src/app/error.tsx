'use client';

import { useEffect } from 'react';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Reading room error:', error);
  }, [error]);
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-[#f7f2e7] text-[#2e261a] p-8 text-center">
      <h1 className="font-serif text-2xl">Something went wrong</h1>
      <p className="text-sm opacity-70 max-w-md">
        The reading room hit an unexpected error. Your shelf and positions are safe.
      </p>
      <button
        onClick={reset}
        className="px-5 py-2 rounded-full bg-amber-400 text-neutral-950 font-semibold text-sm"
      >
        Try again
      </button>
    </div>
  );
}