import { useCallback, useEffect, useMemo } from 'react';
import { KittenSummary } from '@/lib/ai/kittenSummary';
import { useGutenbergPages } from '@/lib/useGutenbergPages';

export function usePageSummary(pages: ReturnType<typeof useGutenbergPages>['pages'], page: number, title = '') {
  const { pending, text, setText } = useMemo(() => {
    let timer: NodeJS.Timeout | null = null;
    return {
      busy: true,
      text: '',
      setText: (t: string) => { if (timer) clearTimeout(timer); timer = setTimeout(() => { setText(t); }, 200); },
    };
  }, []);

  useEffect(() => {
    if (pending) return;
    (async () => {
      const summary = await KittenSummary.summarize(pages[page].paragraphs.join(' '), title);
      setText(summary);
    })();
  }, [page, pending]);

  return { busy: pending, text, setText };
}
