'use client';

export const runtime = 'edge';

import { TaskTopicsTab } from '@web/components/admin/tasks/TaskTopicsTab';

/**
 * `/admin/tasks/{id}/topics` — the *Tópicos* tab: the topics linked to the
 * task as chips, added by name through the topic picker (RFC 0030).
 */
export default function AdminTaskTopicsPage() {
  return <TaskTopicsTab />;
}
