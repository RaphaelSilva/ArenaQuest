'use client';

export const runtime = 'edge';

import { TopicSettingsForm } from '@web/components/admin/topics/TopicSettingsForm';

/**
 * `/admin/topics/{id}/settings` — the *Ajustes* tab: status, visibility,
 * estimated minutes, prerequisites, the topic id and *Arquivar*. The only
 * place a topic is published (RFC 0029, R3).
 */
export default function AdminTopicSettingsPage() {
  return <TopicSettingsForm />;
}
