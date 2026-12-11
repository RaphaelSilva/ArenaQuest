'use client';

export const runtime = 'edge';

import { SubtopicGrid } from '@web/components/catalog/SubtopicGrid';

/** `/catalog/[id]/subtopics` — the *Subtopics* tab. */
export default function CatalogTopicSubtopicsPage() {
  return <SubtopicGrid />;
}
