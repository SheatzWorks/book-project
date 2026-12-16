import { useCallback, useEffect, useMemo, useState } from 'react';
import { summarizeBook } from '@/lib/ai/summarizerClient';
import { useGutenbergPages } from '@/lib/useGutenbergPages';

export function usePageSummary(pages: ReturnType<typeof useGutenbergPages>['pages'], page: number, title = '') {
  const [text, setText] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(true);

  useEffect(() => {
    (async () => {
      try {
        setBusy(true);
        const summary = await summarizeBook({ excerpt: pages[page].paragraphs.join(' '), title }, undefined, undefined);
        setText(summary);
      } catch (e) {
        setText('Summary unavailable');
      } finally {
        setBusy(false);
      }
    })();
  }, [page]);

  return { text, busy };
}
