'use client';

export const runtime = 'edge';

import { TopicSubtopicsTab } from '@web/components/admin/topics/TopicSubtopicsTab';

/**
 * `/admin/topics/{id}/subtopics` — the *Subtópicos* tab: the topic's children
 * in order, with *Novo subtópico* (RFC 0029 §5).
 */
export default function AdminTopicSubtopicsPage() {
  return <TopicSubtopicsTab />;
}
