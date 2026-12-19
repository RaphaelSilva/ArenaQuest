'use client';

import { ConfirmDialog } from '@web/components/admin/shared/ConfirmDialog';
import { SettingsSection } from '@web/components/admin/shared/SettingsSection';
import type { ShowToast } from '@web/components/admin/shared/Toast';
import { Button } from '@web/components/design-system';
import { useAdminTask } from '@web/context/admin-task-context';
import { useDict } from '@web/context/dict-context';
import type { TaskDetail } from '@web/lib/admin-tasks-api';
import { useArchiveTask } from './use-archive-task';

type TaskArchiveSectionProps = {
  task: TaskDetail;
  showToast: ShowToast;
};

/**
 * *Arquivar*: today's confirmation, one `DELETE /admin/tasks/{id}`, then a
 * re-read — the operator stays on the task, which now shows as archived. An
 * archived task is offered no button.
 */
export function TaskArchiveSection({ task, showToast }: TaskArchiveSectionProps) {
  const dict = useDict();
  const d = dict.admin.tasks;
  const { refresh } = useAdminTask();
  const archive = useArchiveTask(showToast, refresh);

  return (
    <SettingsSection
      headingId="tks-archive-heading"
      heading={d.settings.archiveHeading}
      description={d.settings.archiveHelp}
    >
      {task.status === 'archived' ? (
        <p className="text-sm font-medium" style={{ color: 'var(--aq-text2)' }}>{d.settings.archivedNotice}</p>
      ) : (
        <Button
          type="button"
          variant="danger"
          size="md"
          className="min-h-11"
          disabled={archive.archiving}
          isLoading={archive.archiving}
          onClick={() => archive.request(task)}
        >
          {d.detail.archiveButton}
        </Button>
      )}
      {archive.target && (
        <ConfirmDialog message={archive.message} onConfirm={archive.confirm} onCancel={archive.cancel} />
      )}
    </SettingsSection>
  );
}
