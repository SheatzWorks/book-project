/** Single source of truth for catalog categories and their Open Library subjects. */

export const CATEGORIES = [
  'All',
  'Sci-Fi',
  'Classic Literature',
  'Philosophy',
  'Mystery',
  'Fantasy',
  'History',
  'Psychology',
  'Adventure',
  'Literary Fiction',
  'Public Domain',
] as const;

export const SUBJECT_MAP: Record<string, string> = {
  'Sci-Fi': 'science_fiction',
  'Classic Literature': 'classic_literature',
  Philosophy: 'philosophy',
  Mystery: 'mystery',
  Fantasy: 'fantasy',
  History: 'history',
  Psychology: 'psychology',
  Adventure: 'adventure',
  'Literary Fiction': 'fiction',
};

export function subjectFor(category: string): string {
  return SUBJECT_MAP[category] || category.toLowerCase();
}
