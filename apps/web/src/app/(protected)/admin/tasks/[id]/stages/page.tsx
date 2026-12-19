'use client';

export const runtime = 'edge';

import { TaskStagesTab } from '@web/components/admin/tasks/TaskStagesTab';

/**
 * `/admin/tasks/{id}/stages` — the *Etapas* tab: the task's stages in order,
 * each renamed, moved and deleted from its row, and *Nova etapa* (RFC 0030).
 */
export default function AdminTaskStagesPage() {
  return <TaskStagesTab />;
}
