'use client';
import { useEffect, useRef, useState } from 'react';
import { summarizeBook } from '@/lib/ai/summarizerClient';
import { extractiveSummary } from '@/lib/ai/summarizerCore';

export function usePageSummary(pages: { paragraphs: string[] }[], page: number, title: string) {
  const cache = useRef(new Map<number, string>());
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const gen = useCallback(async (i: number) => {
    if (i < 0 || i >= pages.length || cache.current.has(i)) return;
    const body = (pages[i]?.paragraphs ?? []).join(' ');
    if (!body.trim()) return;
    try {
      const out = await summarizeBook({ title, excerpt: body });
      cache.current.set(i, out);
    } catch {
      cache.current.set(i, extractiveSummary(body));
    }
  }, [pages, title]);

  // current + next now; next-next in background on turn
  useEffect(() => {
    let cancel = false;
    (async () => {
      setBusy(true);
      await gen(page);
      if (!cancel) {
        setText(cache.current.get(page) ?? '');
        setBusy(false);
      }
      gen(page + 1); // prefetch next
      setTimeout(() => gen(page + 2), 50); // background next-next
    })();
    return () => {
      cancel = true;
    };
  }, [page, gen]);

  return { text, busy };
}
