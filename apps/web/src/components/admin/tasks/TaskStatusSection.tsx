'use client';

import { useState } from 'react';
import { SettingsSection } from '@web/components/admin/shared/SettingsSection';
import type { ShowToast } from '@web/components/admin/shared/Toast';
import { Badge, Button } from '@web/components/design-system';
import { useAdminTask } from '@web/context/admin-task-context';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import { AdminTasksApiError, type TaskDetail, type TaskStatus } from '@web/lib/admin-tasks-api';

type TaskStatusSectionProps = {
  task: TaskDetail;
  showToast: ShowToast;
};

/** A refused publish: the reasons the API returned, as received. */
function publishReasons(err: unknown): string[] | null {
  if (!(err instanceof AdminTasksApiError) || err.code !== 'TASK_NOT_PUBLISHABLE') return null;
  const reasons = err.details.reasons;
  return Array.isArray(reasons) ? reasons.filter((r): r is string => typeof r === 'string') : [];
}

/**
 * *Status*: the current status and the one transition the API accepts from it
 * besides archiving — a draft is published, an archived task goes back to
 * draft, a published task is offered neither (it returns to draft through
 * archived). A change is saved at once, for either role; a refused publish
 * lists every reason inline and the task stays a draft.
 */
export function TaskStatusSection({ task, showToast }: TaskStatusSectionProps) {
  const client = useApiClient();
  const { refresh } = useAdminTask();
  const dict = useDict();
  const d = dict.admin.tasks;

  const [saving, setSaving] = useState(false);
  const [reasons, setReasons] = useState<string[] | null>(null);
  const [error, setError] = useState('');

  // The reasons explain a refused publish of a draft: any other status drops them.
  if (reasons && task.status !== 'draft') setReasons(null);

  const reasonText: Record<string, string> = {
    NO_STAGES: d.cannotPublish.noStages,
    LINKED_TOPIC_NOT_PUBLISHED: d.cannotPublish.linkedTopicNotPublished,
  };

  async function changeStatus(status: TaskStatus, doneMessage: string) {
    if (saving) return;
    setSaving(true);
    setReasons(null);
    setError('');
    try {
      await client.adminTasks.update(task.id, { status });
      await refresh();
      showToast(doneMessage, 'success');
    } catch (err) {
      const refused = publishReasons(err);
      if (refused) {
        setReasons(refused);
      } else if (err instanceof AdminTasksApiError && err.code === 'INVALID_TRANSITION') {
        setError(d.errors.invalidTransition);
      } else {
        setError(d.errors.failedStatus);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsSection headingId="tks-status-heading" heading={d.detail.statusTitle} description={d.settings.statusHelp}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex-shrink-0" data-testid="task-settings-status">
          <Badge status={task.status}>{d.status[task.status]}</Badge>
        </span>
        {task.status === 'draft' && (
          <Button
            type="button"
            variant="primary"
            size="md"
            className="min-h-11"
            disabled={saving}
            isLoading={saving}
            onClick={() => changeStatus('published', d.settings.published)}
          >
            {d.detail.publishButton}
          </Button>
        )}
        {task.status === 'archived' && (
          <Button
            type="button"
            variant="secondary"
            size="md"
            className="min-h-11"
            disabled={saving}
            isLoading={saving}
            onClick={() => changeStatus('draft', d.settings.movedToDraft)}
          >
            {d.detail.moveToDraftButton}
          </Button>
        )}
      </div>

      {reasons && (
        <div
          role="alert"
          className="mt-3 rounded-md bg-amber-100 px-4 py-3 text-sm text-amber-900 dark:bg-amber-900/30 dark:text-amber-200"
          data-testid="task-publish-reasons"
        >
          <p className="font-medium">{d.cannotPublish.title}</p>
          {reasons.length > 0 && (
            <ul className="mt-1 list-inside list-disc">
              {reasons.map((reason) => (
                <li key={reason}>{reasonText[reason] ?? reason}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="mt-3 text-sm" style={{ color: 'var(--aq-error)' }}>{error}</p>
      )}
    </SettingsSection>
  );
}
