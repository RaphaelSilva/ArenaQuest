'use client';

import { useState } from 'react';
import type { ShowToast } from '@web/components/admin/shared/Toast';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import type { Task } from '@web/lib/admin-tasks-api';

type ArchiveTarget = Pick<Task, 'id' | 'title'>;

/**
 * *Arquivar*, wherever it is offered (the *Ajustes* tab, the task actions
 * menu, a row of the start screen): `request` asks, `confirm` issues one
 * `DELETE /admin/tasks/{id}` and re-reads through `onArchived` (the task in
 * the shell, the list on the start screen), `cancel` drops the question. The caller renders the
 * `ConfirmDialog` while `target` is set, with `message`.
 */
export function useArchiveTask(showToast: ShowToast, onArchived: () => Promise<void>) {
  const client = useApiClient();
  const dict = useDict();
  const d = dict.admin.tasks;
  const [target, setTarget] = useState<ArchiveTarget | null>(null);
  const [archiving, setArchiving] = useState(false);

  async function confirm() {
    if (!target || archiving) return;
    const task = target;
    setTarget(null);
    setArchiving(true);
    try {
      await client.adminTasks.archive(task.id);
      await onArchived();
      showToast(d.settings.archived, 'success');
    } catch {
      // The API's error is a code, never shown raw.
      showToast(d.errors.failedArchive, 'error');
    } finally {
      setArchiving(false);
    }
  }

  return {
    /** The task being asked about, or `null`. */
    target,
    /** The confirmation text for `target`. */
    message: target ? d.confirm.archiveMessage(target.title || d.untitledTask) : '',
    archiving,
    request: setTarget,
    cancel: () => setTarget(null),
    confirm,
  };
}
