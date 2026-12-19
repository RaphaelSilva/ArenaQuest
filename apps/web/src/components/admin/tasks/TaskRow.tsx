'use client';

import Link from 'next/link';
import { ActionMenu, type ActionMenuItem } from '@web/components/admin/ActionMenu';
import { Badge } from '@web/components/design-system';
import { useDict } from '@web/context/dict-context';
import type { Task } from '@web/lib/admin-tasks-api';
import { adminTaskHref } from './AdminTaskTabs';
import { formatTaskUpdated } from './task-updated';

export type TaskRowProps = {
  task: Task;
  /** The row menu's entries. */
  actions: readonly ActionMenuItem[];
};

/**
 * One task of the start screen: its title — the link that opens it — the last
 * update, the status in the build's language, *Abrir* where there is room and
 * a menu. A single click or tap does everything; an archived task is dimmed
 * and still opens. Nothing else is shown (RFC 0030, R4).
 */
export function TaskRow({ task, actions }: TaskRowProps) {
  const dict = useDict();
  const d = dict.admin.tasks;
  const title = task.title || d.untitledTask;
  const href = adminTaskHref(task.id);

  return (
    <li
      className="flex min-w-0 items-center gap-2 border-b py-1 sm:gap-3"
      style={{ borderColor: 'var(--aq-border)' }}
      data-testid="task-row"
      data-task-row={task.id}
    >
      <div className={`flex min-w-0 flex-1 items-center gap-2 sm:gap-3 ${task.status === 'archived' ? 'opacity-50' : ''}`}>
        <div className="min-w-0 flex-1">
          <Link
            href={href}
            className="flex min-h-11 flex-col justify-center rounded-md hover:text-[var(--aq-accent)]"
            style={{ color: 'var(--aq-text)' }}
          >
            <span className="truncate text-sm font-semibold">{title}</span>
            <span className="truncate text-xs font-normal" style={{ color: 'var(--aq-text3)' }}>
              {formatTaskUpdated(dict, task.updatedAt)}
            </span>
          </Link>
        </div>
        <Badge status={task.status} className="flex-shrink-0">
          {d.status[task.status]}
        </Badge>
      </div>
      {/* The title already opens the task; *Abrir* is the explicit control where there is room. */}
      <Link
        href={href}
        aria-label={d.openTask(title)}
        className="hidden min-h-11 flex-shrink-0 items-center rounded-md px-2 text-sm font-semibold hover:underline sm:flex"
        style={{ color: 'var(--aq-accent)' }}
      >
        {d.openTaskShort}
      </Link>
      <ActionMenu label={d.start.rowMenuLabel(title)} items={actions} />
    </li>
  );
}
