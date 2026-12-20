'use client';

export const runtime = 'edge';

import { TaskContentForm } from '@web/components/admin/tasks/TaskContentForm';

/**
 * `/admin/tasks/{id}` — always the *Conteúdo* tab: the base address never
 * redirects by what the task holds (RFC 0030).
 */
export default function AdminTaskContentPage() {
  return <TaskContentForm />;
}
