'use client';

export const runtime = 'edge';

import { TopicMediaTab } from '@web/components/admin/topics/TopicMediaTab';

/**
 * `/admin/topics/{id}/media` — the *Mídia* tab: the uploader and the topic's
 * media list, requested when this route opens (RFC 0029 §5).
 */
export default function AdminTopicMediaPage() {
  return <TopicMediaTab />;
}
