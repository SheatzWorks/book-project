'use client';
import { use } from 'react';
import ReaderShell from '@/components/reader/ReaderShell';

export default function ReadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const decodedId = decodeURIComponent(id);
  return <ReaderShell key={decodedId} id={decodedId} />;
}
