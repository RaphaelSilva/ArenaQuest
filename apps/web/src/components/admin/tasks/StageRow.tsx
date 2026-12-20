'use client';

import { ActionMenu, type ActionMenuItem } from '@web/components/admin/ActionMenu';
import type { RowDrag } from '@web/components/admin/topics/use-sibling-reorder';
import { useDict } from '@web/context/dict-context';
import type { TaskStage } from '@web/lib/admin-tasks-api';

export type StageRowProps = {
  stage: TaskStage;
  /** 1-based place in the list, as shown. */
  position: number;
  /** How many topics are linked to the stage, from the task detail already loaded. */
  topicCount: number;
  /** The row menu's entries. */
  actions: readonly ActionMenuItem[];
  /** The drag wiring; without it the row has no handle and takes no drop. */
  drag?: RowDrag;
};

/**
 * One stage of a task: its position, its label, the number of topics linked
 * to it and a menu. With `drag`, a handle before the position drags the row
 * (from 640 px — a touch screen and the keyboard reorder from the menu) and
 * an accent line shows where a dragged stage would land.
 */
export function StageRow({ stage, position, topicCount, actions, drag }: StageRowProps) {
  const dict = useDict();
  const d = dict.admin.tasks.stages;

  return (
    <li
      className={`flex min-w-0 items-center gap-2 border-b py-1 sm:gap-3 ${drag?.dragging ? 'opacity-50' : ''}`}
      style={{
        borderColor: 'var(--aq-border)',
        boxShadow: drag?.dropEdge
          ? `inset 0 ${drag.dropEdge === 'before' ? '2px' : '-2px'} 0 var(--aq-accent)`
          : undefined,
      }}
      data-testid="stage-row"
      data-stage-row={stage.id}
      data-drop-edge={drag?.dropEdge ?? undefined}
      onDragOver={drag?.onDragOver}
      onDragLeave={drag?.onDragLeave}
      onDrop={drag?.onDrop}
    >
      {drag && (
        <span
          draggable
          aria-hidden="true"
          title={d.dragHint}
          data-testid="stage-drag-handle"
          onDragStart={(event) => {
            const row = event.currentTarget.closest('li');
            if (row && event.dataTransfer?.setDragImage) event.dataTransfer.setDragImage(row, 0, 0);
            drag.onDragStart(event);
          }}
          onDragEnd={drag.onDragEnd}
          className="hidden h-11 w-5 flex-shrink-0 cursor-grab items-center justify-center active:cursor-grabbing sm:flex"
          style={{ color: 'var(--aq-text3)' }}
        >
          <svg viewBox="0 0 12 20" className="h-4 w-3" fill="currentColor">
            <circle cx="3" cy="4" r="1.5" />
            <circle cx="9" cy="4" r="1.5" />
            <circle cx="3" cy="10" r="1.5" />
            <circle cx="9" cy="10" r="1.5" />
            <circle cx="3" cy="16" r="1.5" />
            <circle cx="9" cy="16" r="1.5" />
          </svg>
        </span>
      )}
      <span
        aria-label={d.position(position)}
        className="w-6 flex-shrink-0 text-right font-mono text-xs tabular-nums"
        style={{ color: 'var(--aq-text3)' }}
      >
        {position}
      </span>
      <div className="flex min-h-11 min-w-0 flex-1 flex-col justify-center">
        <span className="truncate text-sm font-semibold" style={{ color: 'var(--aq-text)' }} data-testid="stage-label">
          {stage.label}
        </span>
        <span className="truncate text-xs" style={{ color: 'var(--aq-text3)' }} data-testid="stage-topic-count">
          {d.topicCount(topicCount)}
        </span>
      </div>
      {actions.length > 0 && <ActionMenu label={d.rowMenuLabel(stage.label)} items={actions} />}
    </li>
  );
}
