'use client';

export const runtime = 'edge';

import { TaskSettings } from '@web/components/admin/tasks/TaskSettings';

/**
 * `/admin/tasks/{id}/settings` — the *Ajustes* tab: the status with the one
 * transition the API accepts from it, the task id and *Arquivar* (RFC 0030).
 */
export default function AdminTaskSettingsPage() {
  return <TaskSettings />;
}
