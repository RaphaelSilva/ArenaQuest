'use client';

export const runtime = 'edge';

import { useTopicPage } from '@web/context/topic-page-context';
import { NotesPanel } from '@web/components/catalog/notes/NotesPanel';

/** `/catalog/[id]/notes` — the *Notes* tab. A root topic has no notes, as before. */
export default function CatalogTopicNotesPage() {
  const { topicId, topic } = useTopicPage();
  if (topic.parentId === null) return null;
  // A readable measure inside the wider shell (RFC 0028 §6).
  return (
    <div className="max-w-[760px]">
      <NotesPanel topicId={topicId} />
    </div>
  );
}
