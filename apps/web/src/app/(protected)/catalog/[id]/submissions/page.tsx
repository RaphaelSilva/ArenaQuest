'use client';

export const runtime = 'edge';

import { Suspense } from 'react';
import { SubmissionsPage, SubmissionsTabSkeleton } from '@web/components/catalog/submissions/SubmissionsPage';

/**
 * `/catalog/[id]/submissions` — the *Demonstrations* tab of the topic shell. The
 * topic comes from the shell's context; `?tab=` picks Mine / Class / All.
 */
export default function CatalogSubmissionsPage() {
  return (
    <Suspense fallback={<SubmissionsTabSkeleton />}>
      <SubmissionsPage />
    </Suspense>
  );
}
