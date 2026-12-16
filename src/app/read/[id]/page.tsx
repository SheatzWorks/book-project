'use client';
import { use } from 'react';
import ReaderShell from '@/components/reader/ReaderShell';

export default function ReadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <ReaderShell id={decodeURIComponent(id)} />;
}
