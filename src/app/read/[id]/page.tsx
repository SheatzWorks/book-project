import type { Metadata } from 'next';
import { ReaderClient } from '@/components/reader/ReaderClient';

export const metadata: Metadata = {
  title: 'Reader — Bibliotheca 3D',
  description:
    'Open any volume in the fullscreen reader: interactive 3D book or PDF-style pages, read-aloud with auto page turns, and an on-device summary that grows with the book.',
};

/**
 * The standalone reading experience. One volume per URL — /read/pg-1342 —
 * so a book opens into a dedicated reader instead of pinning itself to the
 * storefront carousel at the top of the page.
 */
export default async function ReadPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ReaderClient bookId={id} />;
}
