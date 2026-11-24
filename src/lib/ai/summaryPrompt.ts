/**
 * Builds the text the on-device model gets to see.
 *
 * The summarizer's context window is one passage, so the excerpt is a
 * deliberate sample of the book rather than the whole volume: the opening
 * (voice, setting), a slice from the middle (plot, conflict) and the final
 * pages (resolution). The worker splits it into passages and folds the
 * passage summaries together. For volumes without a public-domain full text,
 * the catalogue copy is used and the UI says so.
 */
import type { BookItem } from '@/types/book';
import { fetchGutenbergText, stripGutenbergBoilerplate } from '@/lib/gutenberg';

export type SummarySource = 'full-text' | 'excerpt' | 'catalogue';

export interface SummaryInput {
  excerpt: string;
  source: SummarySource;
}

/** Roughly 1,500 tokens — comfortably inside the model's window. */
const EXCERPT_BUDGET = 6000;

function sampleText(text: string, budget: number): string {
  if (text.length <= budget) return text;

  const head = Math.floor(budget * 0.55);
  const middle = Math.floor(budget * 0.3);
  const tail = budget - head - middle;
  const middleStart = Math.max(head, Math.floor((text.length - middle) / 2));

  return [
    text.slice(0, head).trim(),
    text.slice(middleStart, middleStart + middle).trim(),
    text.slice(text.length - tail).trim(),
  ]
    .filter(Boolean)
    .join('\n\n[…]\n\n');
}

function sampleExcerptCopy(book: BookItem): string {
  const excerpt = book.sampleExcerpt;
  if (!excerpt) return '';
  const parts: string[] = [];
  for (const page of excerpt.pages ?? []) parts.push(page);
  for (const chapter of excerpt.chapters ?? []) {
    parts.push(chapter.heading);
    parts.push(...chapter.paragraphs);
  }
  return parts
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter((part) => part.length > 0)
    .join('\n\n');
}

function catalogueCopy(book: BookItem): string {
  return [book.description, book.staffReview]
    .filter((part): part is string => Boolean(part))
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter((part) => part.length > 0)
    .join('\n\n');
}

/** Gathers an excerpt for `book`, or null when there is nothing to read. */
export async function buildSummaryInput(book: BookItem): Promise<SummaryInput | null> {
  if (book.gutenbergId) {
    const raw = await fetchGutenbergText(book.gutenbergId);
    if (raw) {
      const text = stripGutenbergBoilerplate(raw).replace(/\s+/g, ' ').trim();
      if (text.length > 500) {
        return { excerpt: sampleText(text, EXCERPT_BUDGET), source: 'full-text' };
      }
    }
  }

  // Curated volumes ship real prose pages even without a public-domain text.
  const excerpt = sampleExcerptCopy(book);
  if (excerpt.length > 500) {
    return { excerpt: sampleText(excerpt, EXCERPT_BUDGET), source: 'excerpt' };
  }

  const copy = catalogueCopy(book);
  // Subject-tag lists ("Courtship — Fiction · Love stories") pass a naive
  // length check but give the model nothing to work with, and it fills the
  // gap by inventing. Require prose-sized copy instead.
  const words = copy.split(/\s+/).filter(Boolean).length;
  if (copy.length > 200 && words >= 35) {
    return { excerpt: copy.slice(0, EXCERPT_BUDGET), source: 'catalogue' };
  }

  return null;
}
