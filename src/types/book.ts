export type CarouselVariant = 'perspective-flow' | 'book-shelf-flow';

export interface BookChapter {
  heading: string;
  paragraphs: string[];
}

export interface BookSampleExcerpt {
  title?: string;
  subtitle?: string;
  chapters?: BookChapter[];
  chapter?: string;
  pages?: string[];
}

export interface BookItem {
  id: string;
  title: string;
  author: string;
  coverUrl: string;
  rating: number;
  reviewsCount: number;
  price: number;
  isKindleUnlimited: boolean;
  spineWidth: number; // e.g. 0.15 - 0.25 in 3D units
  genre: string;
  description?: string;
  pages?: number;
  pagesCount?: number;
  publishedYear?: number;
  publisher?: string;
  isbn?: string;
  spineColor?: string;
  coverColor?: string;
  staffReview?: string;
  readingTime?: string;
  audioLength?: string;
  bestsellerRank?: string;
  sampleExcerpt?: BookSampleExcerpt;
  pdfUrl?: string;
  archiveOrgId?: string;
  gutenbergId?: number;
  buyUrl?: string;
  inStock?: boolean;
  formats?: ('Hardcover' | 'Paperback' | 'Collector Clothbound' | 'Digital 3D Edition')[];
}

export type ReadingFormat = '3d' | 'pdf';

export interface BookShowcaseCarouselProps {
  books: BookItem[];
  variant?: CarouselVariant;
  depthPerspective?: number;
  tiltSensitivity?: number;
  autoRotate?: boolean;
  cameraFov?: number;
  enableKeyboardNav?: boolean;
  onBookSelect?: (book: BookItem) => void;
  /**
   * "Read 3D" request — selects this book in the ring when it is present.
   * `page` (0-based) comes from a shared link and is applied once the text is
   * paginated.
   */
  openBookRequest?: { book: BookItem; nonce: number; page?: number } | null;
  className?: string;
}
