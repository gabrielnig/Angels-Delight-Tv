import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { CAPTIONS_FEATURE } from '@ad/shared/features';

/** The caption screens do not exist while the feature is switched off (D-452). */
export default function CaptionsLayout({ children }: { children: ReactNode }) {
  if (!CAPTIONS_FEATURE) notFound();
  return children;
}
