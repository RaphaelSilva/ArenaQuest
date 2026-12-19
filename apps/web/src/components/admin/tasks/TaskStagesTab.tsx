'use client';

import type { ActionMenuItem } from '@web/components/admin/ActionMenu';
import { Toast, useToast } from '@web/components/admin/shared/Toast';
import { Button } from '@web/components/design-system';
import { useAdminTask } from '@web/context/admin-task-context';
import { useDict } from '@web/context/dict-context';
import type { TaskStage } from '@web/lib/admin-tasks-api';
import { StageRow } from './StageRow';
import { useStageActions } from './use-stage-actions';
import { useStageReorder } from './use-stage-reorder';

/**
 * The *Etapas* tab: the task's stages in order — position, label and the
 * number of topics linked to each, read from the task the shell already
 * loaded — with *Nova etapa* and a row menu that renames, moves up or down,
 * opens *Tópicos da etapa…* and deletes; on a desktop a stage can also be dragged. Every change is
 * saved at once: the tab holds no typed state outside its dialogs.
 */
export function TaskStagesTab() {
  const { task } = useAdminTask();
  const dict = useDict();
  const d = dict.admin.tasks.stages;
  const { toast, showToast } = useToast();
  const actions = useStageActions(showToast);
  const reorder = useStageReorder(showToast);

  if (!task) return null;

  // The API refuses to delete a stage of a published task; the entry says so by being off.
  const deleteLocked = task.status === 'published';

  /** One stage's menu, in its fixed order. A new entry is one more line here. */
  const rowActions = (stage: TaskStage): ActionMenuItem[] => [
    { key: 'rename', label: d.rename, onSelect: () => actions.rename(stage) },
    ...(reorder.canMoveUp(stage) ? [{ key: 'move-up', label: d.moveUp, onSelect: () => reorder.moveUp(stage) }] : []),
    ...(reorder.canMoveDown(stage)
      ? [{ key: 'move-down', label: d.moveDown, onSelect: () => reorder.moveDown(stage) }]
      : []),
    { key: 'topics', label: d.stageTopics, onSelect: () => actions.editTopics(stage) },
    { key: 'delete', label: d.deleteButton, danger: true, disabled: deleteLocked, onSelect: () => actions.remove(stage) },
  ];

  const stages = reorder.stages;

  return (
    <div className="flex min-w-0 flex-1 flex-col pb-6" data-testid="task-stages">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold" style={{ color: 'var(--aq-text)' }}>
          {d.heading(stages.length)}
        </h2>
        <Button type="button" variant="primary" size="md" className="min-h-11" onClick={actions.create}>
          {d.newStage}
        </Button>
      </div>

      {stages.length === 0 ? (
        <p
          className="rounded-lg border border-dashed px-4 py-10 text-center text-sm"
          style={{ borderColor: 'var(--aq-border2)', color: 'var(--aq-text2)' }}
          data-testid="stages-empty"
        >
          {d.emptyTab}
        </p>
      ) : (
        <ol aria-label={d.listLabel} className="border-t" style={{ borderColor: 'var(--aq-border)' }}>
          {stages.map((stage, i) => (
            <StageRow
              key={stage.id}
              stage={stage}
              position={i + 1}
              topicCount={task.stageTopicIds[stage.id]?.length ?? 0}
              actions={rowActions(stage)}
              drag={stages.length > 1 ? reorder.dragFor(stage) : undefined}
            />
          ))}
        </ol>
      )}

      <p className="mt-4 text-xs" style={{ color: 'var(--aq-text3)' }} data-testid="stages-save-note">
        {d.savedAtOnce}
        {stages.length > 1 && <span className="hidden sm:inline"> {d.dragHint}</span>}
        {deleteLocked && stages.length > 0 && <span> {d.errorDeleteForbidden}</span>}
      </p>

      {actions.dialogs}
      {toast && <Toast toast={toast} />}
    </div>
  );
}
