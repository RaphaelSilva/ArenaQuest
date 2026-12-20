'use client';

import { useState } from 'react';
import { ActionMenu, type ActionMenuItem } from '@web/components/admin/ActionMenu';
import { ConfirmDialog } from '@web/components/admin/shared/ConfirmDialog';
import { Toast, useToast } from '@web/components/admin/shared/Toast';
import { useAdminTask } from '@web/context/admin-task-context';
import { useDict } from '@web/context/dict-context';
import type { TaskDetail } from '@web/lib/admin-tasks-api';
import { RenameTaskDialog } from './RenameTaskDialog';
import { useArchiveTask } from './use-archive-task';

/**
 * The shell's menu for the task itself: *Renomear*, *Arquivar* and
 * *Copiar ID*. An archived task is not offered *Arquivar*; it archives through
 * the same hook as the *Ajustes* tab.
 */
export function TaskActionsMenu({ task }: { task: TaskDetail }) {
  const dict = useDict();
  const d = dict.admin.tasks;
  const { toast, showToast } = useToast();
  const { refresh } = useAdminTask();
  const archive = useArchiveTask(showToast, refresh);
  const [renaming, setRenaming] = useState(false);

  async function copyId() {
    try {
      await navigator.clipboard.writeText(task.id);
      showToast(d.settings.idCopied, 'success');
    } catch {
      showToast(d.settings.idCopyFailed, 'error');
    }
  }

  const items: ActionMenuItem[] = [
    { key: 'rename', label: d.actions.rename, onSelect: () => setRenaming(true) },
    ...(task.status === 'archived'
      ? []
      : [{ key: 'archive', label: d.actions.archive, danger: true, onSelect: () => archive.request(task) }]),
    { key: 'copy-id', label: d.actions.copyId, onSelect: () => void copyId() },
  ];

  return (
    <>
      <ActionMenu label={d.actions.menuLabel} items={items} className="ml-auto flex-shrink-0" />
      {renaming && <RenameTaskDialog task={task} onClose={() => setRenaming(false)} showToast={showToast} onRenamed={refresh} />}
      {archive.target && (
        <ConfirmDialog message={archive.message} onConfirm={archive.confirm} onCancel={archive.cancel} />
      )}
      {toast && <Toast toast={toast} />}
    </>
  );
}
