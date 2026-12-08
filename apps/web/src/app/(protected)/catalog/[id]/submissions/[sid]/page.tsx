'use client';

export const runtime = 'edge';

import { Suspense, use } from 'react';
import { SubmissionsPage, SubmissionsTabSkeleton } from '@web/components/catalog/submissions/SubmissionsPage';

type CatalogSubmissionLinkPageProps = {
  params: Promise<{ id: string; sid: string }>;
};

/**
 * `/catalog/[id]/submissions/[sid]` — the direct link to one submission: the
 * *Demonstrations* tab of the topic shell with the viewer open on it. The topic
 * comes from the shell's context. The link only encodes ids; whether the caller
 * may see it is the API's decision, and a `404` renders the tab's not-found
 * state.
 */
export default function CatalogSubmissionLinkPage({ params }: CatalogSubmissionLinkPageProps) {
  const { sid } = use(params);
  return (
    <Suspense fallback={<SubmissionsTabSkeleton />}>
      <SubmissionsPage submissionId={sid} />
    </Suspense>
  );
}
