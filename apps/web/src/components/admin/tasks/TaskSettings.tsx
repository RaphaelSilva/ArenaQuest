'use client';

import { IdCopySection } from '@web/components/admin/shared/IdCopySection';
import { Toast, useToast } from '@web/components/admin/shared/Toast';
import { useAdminTask } from '@web/context/admin-task-context';
import { useDict } from '@web/context/dict-context';
import { TaskArchiveSection } from './TaskArchiveSection';
import { TaskStatusSection } from './TaskStatusSection';

/**
 * The *Ajustes* tab: a list of sections — status, the task id, *Arquivar*.
 * Every change is saved at once, so the tab has no save bar and holds no typed
 * state; it reads the task from the shell's context and follows any change
 * made from the actions menu.
 */
export function TaskSettings() {
  const { task } = useAdminTask();
  const dict = useDict();
  const d = dict.admin.tasks.settings;
  const { toast, showToast } = useToast();

  if (!task) return null;

  return (
    <div className="flex min-w-0 flex-1 flex-col pb-6" data-testid="task-settings">
      <TaskStatusSection key={task.id} task={task} showToast={showToast} />
      <IdCopySection
        value={task.id}
        headingId="tks-id-heading"
        heading={d.idHeading}
        description={d.idHelp}
        copyLabel={d.copyId}
        copiedLabel={d.idCopied}
        copyFailedLabel={d.idCopyFailed}
        valueTestId="task-id-value"
      />
      <TaskArchiveSection task={task} showToast={showToast} />
      {toast && <Toast toast={toast} />}
    </div>
  );
}
