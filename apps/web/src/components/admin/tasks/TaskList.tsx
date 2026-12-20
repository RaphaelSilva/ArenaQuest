'use client';

import { useState } from 'react';
import type { ActionMenuItem } from '@web/components/admin/ActionMenu';
import { ConfirmDialog } from '@web/components/admin/shared/ConfirmDialog';
import { ShowArchivedToggle } from '@web/components/admin/shared/ShowArchivedToggle';
import { Toast, useToast } from '@web/components/admin/shared/Toast';
import { useShowArchived } from '@web/components/admin/shared/use-show-archived';
import { normalizeSearch } from '@web/components/admin/topics/topic-search';
import { useDict } from '@web/context/dict-context';
import type { Task } from '@web/lib/admin-tasks-api';
import { RenameTaskDialog } from './RenameTaskDialog';
import type { TaskStatusFilter } from './TaskFilters';
import { TaskRow } from './TaskRow';
import { useArchiveTask } from './use-archive-task';

type TaskListProps = {
  /** Every task `GET /admin/tasks` returned, in the API's order. */
  tasks: readonly Task[];
  query: string;
  status: TaskStatusFilter;
  /** Re-reads the list after a write. */
  reload: () => Promise<void>;
};

/**
 * The tasks of the start screen, narrowed by the search (case- and
 * accent-insensitive, the backoffice's one rule) and the status filter: the
 * live ones, then the archived ones in their own dimmed group. The shared
 * toggle hides that group — unless the filter asks for archived tasks, which
 * then are the list. Each row's menu renames and archives from here.
 */
export function TaskList({ tasks, query, status, reload }: TaskListProps) {
  const dict = useDict();
  const d = dict.admin.tasks;
  const { toast, showToast } = useToast();
  const archive = useArchiveTask(showToast, reload);
  const [renaming, setRenaming] = useState<Task | null>(null);
  const [showArchived] = useShowArchived();

  const needle = normalizeSearch(query);
  const matches = tasks.filter(
    (task) => (status === 'all' || task.status === status) && (!needle || normalizeSearch(task.title).includes(needle)),
  );
  const live = matches.filter((task) => task.status !== 'archived');
  const archived = matches.filter((task) => task.status === 'archived');
  // The toggle belongs to the unfiltered view: a status filter already says what is listed.
  const toggleApplies = status === 'all';
  const archivedListed = !toggleApplies || showArchived;
  const hasArchived = tasks.some((task) => task.status === 'archived');

  function rowActions(task: Task): ActionMenuItem[] {
    return [
      { key: 'rename', label: d.actions.rename, onSelect: () => setRenaming(task) },
      ...(task.status === 'archived'
        ? []
        : [{ key: 'archive', label: d.actions.archive, danger: true, onSelect: () => archive.request(task) }]),
    ];
  }

  const rows = (list: readonly Task[], label: string) => (
    <ul aria-label={label} className="min-w-0 border-t" style={{ borderColor: 'var(--aq-border)' }}>
      {list.map((task) => (
        <TaskRow key={task.id} task={task} actions={rowActions(task)} />
      ))}
    </ul>
  );

  const nothingListed = live.length === 0 && (archived.length === 0 || !archivedListed);

  return (
    <section className="flex min-w-0 flex-col gap-2" data-testid="tasks-start-list">
      {live.length > 0 && rows(live, d.start.listLabel)}
      {nothingListed && (
        <p className="py-8 text-center text-sm" style={{ color: 'var(--aq-text2)' }} data-testid="tasks-start-no-match">
          {d.start.noMatch}
        </p>
      )}
      {toggleApplies && hasArchived && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 pt-2">
          <h2
            id="tasks-archived-heading"
            className="text-xs font-semibold uppercase tracking-wide"
            style={{ color: 'var(--aq-text3)' }}
          >
            {d.start.archivedHeading}
          </h2>
          <ShowArchivedToggle label={d.start.showArchived} />
        </div>
      )}
      {archivedListed && archived.length > 0 && (
        <div data-testid="tasks-start-archived">{rows(archived, d.start.archivedHeading)}</div>
      )}

      {renaming && (
        <RenameTaskDialog task={renaming} onClose={() => setRenaming(null)} showToast={showToast} onRenamed={reload} />
      )}
      {archive.target && (
        <ConfirmDialog message={archive.message} onConfirm={archive.confirm} onCancel={archive.cancel} />
      )}
      {toast && <Toast toast={toast} />}
    </section>
  );
}
