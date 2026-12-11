import { describe, it, expect } from 'vitest';
import { splitChapters, paginateBookText } from '@/lib/gutenberg';

describe('chapter detection', () => {
  it('recognizes titled headings', () => {
    const ch = splitChapters('CHAPTER I. Down the Rabbit-Hole\n\nAlice was beginning…\n\nCHAPTER II. The Pool of Tears\n\nCuriouser…');
    expect(ch.length).toBe(2);
    expect(ch[0].heading).toContain('Down the Rabbit-Hole');
  });

  it('does not treat prose as a heading', () => {
    const ch = splitChapters('Part of the problem was the money.\n\nBook sales increased last year.');
    expect(ch.length).toBe(1);
    expect(ch[0].heading).toBe('');
  });

  it('paginates without dropping text', () => {
    const pages = paginateBookText('CHAPTER I\n\n' + 'word '.repeat(2000));
    expect(pages.length).toBeGreaterThan(1);
    expect(pages[0].chapterHeading).toBe('CHAPTER I');
  });
});