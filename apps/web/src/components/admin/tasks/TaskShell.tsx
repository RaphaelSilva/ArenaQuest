'use client';

import type { ReactNode } from 'react';
import { Badge } from '@web/components/design-system';
import { Spinner } from '@web/components/spinner';
import { useAdminTask } from '@web/context/admin-task-context';
import { useDict } from '@web/context/dict-context';
import { AdminTaskTabs } from './AdminTaskTabs';
import { TaskActionsMenu } from './TaskActionsMenu';
import { TaskNotFound } from './TaskNotFound';
import { TaskPath } from './TaskPath';

/**
 * The frame every tab of `/admin/tasks/{id}` shares: the path, the title with
 * its status in the build's language and the actions menu, the tab bar and the active tab's route.
 * It reads the task `AdminTaskProvider` loaded, and renders the tab only once
 * the task is known: a tab never sees a missing task.
 */
export function TaskShell({ children }: { children: ReactNode }) {
  const dict = useDict();
  const d = dict.admin.tasks;
  const { task, loading, error } = useAdminTask();

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center" role="status" aria-label={d.shell.loading}>
        <Spinner className="h-8 w-8 text-zinc-600" />
      </div>
    );
  }

  if (!task) return <TaskNotFound error={error} />;

  const title = task.title || d.untitledTask;

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden" style={{ backgroundColor: 'var(--aq-bg)' }}>
      <header
        className="flex-shrink-0 border-b px-4 pt-2 sm:px-6 sm:pt-4"
        style={{ borderColor: 'var(--aq-border)' }}
      >
        <TaskPath title={title} />
        <div className="flex min-w-0 items-center gap-3 pb-2 sm:pt-2">
          <h1
            className="min-w-0 truncate text-xl font-bold sm:text-[28px]"
            style={{ color: 'var(--aq-text)', fontFamily: "'Space Grotesk', sans-serif", letterSpacing: '-0.5px' }}
          >
            {title}
          </h1>
          <Badge status={task.status} className="flex-shrink-0">
            {d.status[task.status]}
          </Badge>
          <TaskActionsMenu task={task} />
        </div>
        <AdminTaskTabs taskId={task.id} />
      </header>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto px-4 pt-4 sm:px-6 sm:pt-6">
        {children}
      </div>
    </div>
  );
}
