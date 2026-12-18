'use client';

export const runtime = 'edge';

import { TopicContentForm } from '@web/components/admin/topics/TopicContentForm';

/**
 * `/admin/topics/{id}` — always the *Conteúdo* tab: the address never
 * redirects by what the topic holds (RFC 0029, R4).
 */
export default function AdminTopicContentPage() {
  return <TopicContentForm />;
}
