'use client';

import { NotFoundState } from '@web/components/admin/shared/NotFoundState';
import { useDict } from '@web/context/dict-context';
import { adminTaskHref } from './AdminTaskTabs';

type TaskNotFoundProps = {
  /** The load failure's message; when set it replaces the not-found copy. */
  error?: string;
};

/**
 * What `/admin/tasks/{id}` shows when the id matches no task — or when the
 * task could not be loaded — with the way back to the start screen.
 */
export function TaskNotFound({ error = '' }: TaskNotFoundProps) {
  const dict = useDict();
  const d = dict.admin.tasks.notFound;

  return (
    <NotFoundState
      title={d.title}
      message={d.message}
      backHref={adminTaskHref(null)}
      backLabel={d.backLink}
      error={error}
      testId="admin-task-not-found"
    />
  );
}
