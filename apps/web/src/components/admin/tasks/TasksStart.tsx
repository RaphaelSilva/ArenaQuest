'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@web/components/design-system';
import { Spinner } from '@web/components/spinner';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import { adminTaskHref } from './AdminTaskTabs';
import { CreateTaskDialog } from './CreateTaskDialog';
import { TaskFilters, type TaskStatusFilter } from './TaskFilters';
import { TaskList } from './TaskList';
import { useTaskList } from './use-task-list';

/**
 * The start screen, `/admin/tasks`: where the operator chooses what to work
 * on. A search and a status filter over every task, the tasks as rows that
 * open the task and carry a menu, and *Nova tarefa*, which asks for a title
 * and opens the task it creates. One list request per mount and per write.
 */
export function TasksStart() {
  const router = useRouter();
  const client = useApiClient();
  const { tasks, loading, failed, reload } = useTaskList();
  const dict = useDict();
  const d = dict.admin.tasks;
  const [showCreate, setShowCreate] = useState(false);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<TaskStatusFilter>('all');

  // A new task opens at its own address as soon as it exists.
  async function handleCreate(title: string) {
    const created = await client.adminTasks.create({ title });
    router.push(adminTaskHref(created.id));
  }

  const newTaskButton = (
    <Button type="button" variant="primary" size="md" className="min-h-11 flex-shrink-0" onClick={() => setShowCreate(true)}>
      {d.newButton}
    </Button>
  );
  const hasTasks = tasks.length > 0;

  let body;
  if (loading) {
    body = (
      <div className="flex flex-1 items-center justify-center py-16" role="status" aria-label={d.start.loading}>
        <Spinner className="h-8 w-8 text-zinc-600" />
      </div>
    );
  } else if (!hasTasks && failed) {
    body = (
      <div className="flex flex-col items-center gap-3 py-16 text-center" data-testid="tasks-start-error">
        <p role="alert" className="text-sm" style={{ color: 'var(--aq-error)' }}>{d.errorLoading}</p>
        <Button type="button" variant="secondary" size="md" className="min-h-11" onClick={() => void reload()}>
          {d.start.retry}
        </Button>
      </div>
    );
  } else if (!hasTasks) {
    body = (
      <div
        className="flex flex-col items-center gap-4 rounded-lg border border-dashed px-4 py-12 text-center"
        style={{ borderColor: 'var(--aq-border2)' }}
        data-testid="tasks-start-empty"
      >
        <p className="text-sm" style={{ color: 'var(--aq-text2)' }}>{d.empty}</p>
        {newTaskButton}
      </div>
    );
  } else {
    body = (
      <>
        {failed && <p role="alert" className="text-sm" style={{ color: 'var(--aq-error)' }}>{d.errorLoading}</p>}
        <TaskFilters query={query} onQueryChange={setQuery} status={status} onStatusChange={setStatus} />
        <TaskList tasks={tasks} query={query} status={status} reload={reload} />
      </>
    );
  }

  return (
    <main
      className="flex min-w-0 flex-1 flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--aq-bg)' }}
      data-testid="tasks-start"
    >
      <header
        className="flex flex-shrink-0 flex-wrap items-center justify-between gap-3 border-b px-4 py-4 sm:px-6"
        style={{ borderColor: 'var(--aq-border)' }}
      >
        <div className="min-w-0">
          <h1
            className="text-xl font-bold sm:text-[28px]"
            style={{ color: 'var(--aq-text)', fontFamily: "'Space Grotesk', sans-serif", letterSpacing: '-0.5px' }}
          >
            {d.title}
          </h1>
          <p className="text-sm" style={{ color: 'var(--aq-text2)' }}>{d.subtitle}</p>
        </div>
        {hasTasks && newTaskButton}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-6">
        <div className="mx-auto flex w-full min-w-0 max-w-4xl flex-col gap-6">{body}</div>
      </div>

      {showCreate && <CreateTaskDialog onSubmit={handleCreate} onClose={() => setShowCreate(false)} />}
    </main>
  );
}
