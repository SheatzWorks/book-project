import { BookItem } from '@/types/book';
import { PageContent } from '@/components/books/textures';

export interface FormattedBookChapter {
  id: string;
  title: string;
  startPage: number;
}

/** Legitimate reading destination. Never links to unauthorized scans. */
export function getBookPdfUrl(book: BookItem): string {
  if (book.gutenbergId) return `https://www.gutenberg.org/ebooks/${book.gutenbergId}`;
  if (book.buyUrl) return book.buyUrl;
  const t = encodeURIComponent(book.title);
  const a = encodeURIComponent(book.author);
  return `https://archive.org/search.php?query=title%3A%28${t}%29+AND+creator%3A%28${a}%29+AND+mediatype%3Atexts`;
}

/** Honest pages only: real metadata, real excerpt (if any), and where to read.
 *  No invented CIP data, no fabricated reviews, no generated filler. */
export function generateReadableBookPages(book: BookItem): PageContent[] {
  const pages: PageContent[] = [];
  pages.push({
    chapterHeading: book.title.toUpperCase(),
    paragraphs: [
      `by ${book.author}`,
      book.publishedYear ? `First published ${book.publishedYear}` : '',
      book.publisher ? `Publisher: ${book.publisher}` : '',
    ].filter(Boolean),
    pageNumber: 1,
    totalPages: 0,
  });
  let n = 2;
  for (const ch of book.sampleExcerpt?.chapters ?? []) {
    const paras = ch.paragraphs ?? [];
    for (let i = 0; i < paras.length; i += 2) {
      pages.push({
        chapterHeading: i === 0 ? ch.heading : undefined,
        paragraphs: paras.slice(i, i + 2),
        pageNumber: n++,
        totalPages: 0,
      });
    }
  }
  const where = book.gutenbergId
    ? `Read the full public-domain text at gutenberg.org/ebooks/${book.gutenbergId}.`
    : 'This edition has no in-app full text. Find a copy via your library, Open Library, or a bookseller.';
  pages.push({
    chapterHeading: 'WHERE TO READ',
    paragraphs: [where, book.description ?? ''].filter(Boolean),
    pageNumber: n,
    totalPages: 0,
  });
  return pages.map((p) => ({ ...p, totalPages: pages.length }));
}