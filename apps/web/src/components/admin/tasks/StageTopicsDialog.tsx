'use client';

import { useRef } from 'react';
import { TopicPickerDialog } from '@web/components/admin/topics/TopicPickerDialog';
import { useAdminTask } from '@web/context/admin-task-context';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import type { TaskStage } from '@web/lib/admin-tasks-api';
import { LinkedTopicChips } from './LinkedTopicChips';
import { useLinkedTopics } from './use-linked-topics';

type StageTopicsDialogProps = {
  stage: TaskStage;
  onClose: () => void;
};

/**
 * *Tópicos da etapa…*: the stage's own topics as chips above the topic
 * picker, in the picker's dialog — focus starts in the search field and is
 * trapped, Escape closes, and under 640 px it fills the screen. It offers the
 * topics linked to the task (the API refuses any other), minus the archived
 * ones and the ones already linked to the stage. Each add or
 * remove is one `POST …/stages/{id}/topics` with the full list; the dialog
 * stays open, so several topics can be linked in a row.
 */
export function StageTopicsDialog({ stage, onClose }: StageTopicsDialogProps) {
  const client = useApiClient();
  const { task, topics, refresh } = useAdminTask();
  const dict = useDict();
  const d = dict.admin.tasks.topics;

  const taskId = task?.id ?? '';
  const linked = useLinkedTopics({
    saved: task?.stageTopicIds[stage.id] ?? [],
    topics,
    offerDrafts: true,
    within: task?.taskTopicIds,
    save: async (ids) => {
      await client.adminTasks.setStageTopics(taskId, stage.id, ids);
      await refresh();
    },
  });

  const chipsRef = useRef<HTMLDivElement | null>(null);

  if (!task) return null;

  function remove(id: string) {
    // The chip's own button is about to go: keep the keyboard in the dialog, on its search field.
    chipsRef.current?.closest('[role="dialog"]')?.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
    void linked.remove(id);
  }

  return (
    <TopicPickerDialog
      heading={d.stageHeading(stage.label)}
      description={task.taskTopicIds.length === 0 ? d.stageNoTaskTopics : d.stageHelp}
      label={d.searchLabel}
      topics={topics}
      exclude={linked.exclude}
      onPick={(topic) => void linked.add(topic.id)}
      onClose={onClose}
    >
      <div ref={chipsRef} className="mb-4 max-h-[30dvh] flex-shrink-0 overflow-y-auto" data-testid="stage-topics">
        <LinkedTopicChips
          ids={linked.ids}
          topics={topics}
          label={d.stageListLabel(stage.label)}
          emptyText={d.stageEmpty}
          busy={linked.busy}
          onRemove={remove}
        />
        {linked.error && (
          <p role="alert" className="mt-3 text-sm" style={{ color: 'var(--aq-error)' }} data-testid="linked-topics-error">
            {linked.error}
          </p>
        )}
      </div>
    </TopicPickerDialog>
  );
}
