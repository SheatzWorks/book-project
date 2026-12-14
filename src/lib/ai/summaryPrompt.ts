/**
 * Builds the text the on-device model gets to see.
 *
 * The excerpt is a chapter-aware sample of the WHOLE book: every chapter (or an
 * evenly-spaced selection for very long books) contributes its opening paragraphs,
 * so the summary covers the full arc instead of only the first few pages. Paragraph
 * boundaries are preserved and cuts snap to them, so no sentence or word is severed
 * and the table of contents is never mistaken for the opening of the story.
 */
import type { BookItem } from '@/types/book';
import { fetchGutenbergText, stripGutenbergBoilerplate, splitChapters } from '@/lib/gutenberg';

export type SummarySource = 'full-text' | 'excerpt' | 'catalogue';

export interface SummaryInput {
  excerpt: string;
  source: SummarySource;
}

/** ~2,250 tokens of source, split into passages the model summarizes one at a time. */
const EXCERPT_BUDGET = 9000;

/** For very long books, sample this many evenly-spaced chapters. */
const MAX_CHAPTERS = 24;

/** Leading paragraphs of a chapter, snapped to paragraph/sentence boundaries. */
function leadText(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const paras = text.split(/\n\n+/);
  let out = '';
  for (const para of paras) {
    if (out.length + 2 + para.length > limit) {
      if (!out) {
        for (const sent of para.split(/(?<=[.!?])\s+/)) {
          if (out && out.length + 1 + sent.length > limit) break;
          out = out ? out + ' ' + sent : sent;
        }
        if (!out) out = para.slice(0, limit);
      }
      break;
    }
    out = out ? out + '\n\n' + para : para;
  }
  return out.trim();
}

/** Chapter-aware sample covering the whole volume, structure preserved. */
function sampleByChapter(text: string, budget: number): string {
  const chapters = splitChapters(text);
  if (chapters.length === 0) return text.slice(0, budget);
  let selected = chapters;
  if (chapters.length > MAX_CHAPTERS) {
    selected = [];
    const step = (chapters.length - 1) / (MAX_CHAPTERS - 1);
    for (let i = 0; i < MAX_CHAPTERS; i++) selected.push(chapters[Math.round(i * step)]);
  }
  const per = Math.max(220, Math.floor(budget / selected.length));
  const parts: string[] = [];
  for (const ch of selected) {
    const body = leadText(ch.text, per);
    if (body) parts.push(ch.heading ? `${ch.heading}\n${body}` : body);
  }
  return parts.join('\n\n[…]\n\n');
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
      const text = stripGutenbergBoilerplate(raw).trim();
      if (text.length > 500) {
        return { excerpt: sampleByChapter(text, EXCERPT_BUDGET), source: 'full-text' };
      }
    }
  }
  const excerpt = sampleExcerptCopy(book);
  if (excerpt.length > 500) {
    return { excerpt: sampleByChapter(excerpt, EXCERPT_BUDGET), source: 'excerpt' };
  }
  const copy = catalogueCopy(book);
  const words = copy.split(/\s+/).filter(Boolean).length;
  if (copy.length > 200 && words >= 35) {
    return { excerpt: copy.slice(0, EXCERPT_BUDGET), source: 'catalogue' };
  }
  return null;
}