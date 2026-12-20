'use client';

import { useRef, useState } from 'react';
import { Toast, useToast } from '@web/components/admin/shared/Toast';
import { TopicPickerDialog } from '@web/components/admin/topics/TopicPickerDialog';
import { Button } from '@web/components/design-system';
import { useAdminTask } from '@web/context/admin-task-context';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import { LinkedTopicChips } from './LinkedTopicChips';
import { useLinkedTopics } from './use-linked-topics';

/**
 * The *Tópicos* tab: the topics linked to the task as chips, and *Adicionar
 * tópico*, which opens the topic picker — by title or tag, over the list the
 * shell already loaded. Archived topics are not offered, a draft one only
 * while the task is a draft, a linked one never. Every change is saved at
 * once with the full list of ids (`POST /admin/tasks/{id}/topics`).
 */
export function TaskTopicsTab() {
  const client = useApiClient();
  const { task, topics, refresh } = useAdminTask();
  const dict = useDict();
  const d = dict.admin.tasks.topics;
  const { toast, showToast } = useToast();
  const [picking, setPicking] = useState(false);
  const addRef = useRef<HTMLButtonElement | null>(null);

  const taskId = task?.id ?? '';
  const linked = useLinkedTopics({
    saved: task?.taskTopicIds ?? [],
    topics,
    offerDrafts: task?.status === 'draft',
    save: async (ids) => {
      await client.adminTasks.setTaskTopics(taskId, ids);
      await refresh();
    },
  });

  if (!task) return null;

  async function remove(id: string) {
    // The chip's own button is about to go: keep the keyboard in the tab.
    addRef.current?.focus();
    if (await linked.remove(id)) showToast(d.unlinked, 'success');
  }

  async function add(topicId: string) {
    setPicking(false);
    if (await linked.add(topicId)) showToast(d.linked, 'success');
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col pb-6" data-testid="task-topics">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold" style={{ color: 'var(--aq-text)' }}>
          {d.heading(linked.ids.length)}
        </h2>
        <Button
          ref={addRef}
          type="button"
          variant="primary"
          size="md"
          className="min-h-11"
          aria-haspopup="dialog"
          onClick={() => setPicking(true)}
        >
          {d.add}
        </Button>
      </div>
      <p className="mb-4 text-xs" style={{ color: 'var(--aq-text3)' }}>
        {d.help}
      </p>

      {linked.error && (
        <p role="alert" className="mb-3 text-sm" style={{ color: 'var(--aq-error)' }} data-testid="linked-topics-error">
          {linked.error}
        </p>
      )}

      <LinkedTopicChips
        ids={linked.ids}
        topics={topics}
        label={d.listLabel}
        emptyText={d.empty}
        busy={linked.busy}
        onRemove={(id) => void remove(id)}
      />

      <p className="mt-4 text-xs" style={{ color: 'var(--aq-text3)' }} data-testid="topics-save-note">
        {d.savedAtOnce}
      </p>

      {picking && (
        <TopicPickerDialog
          heading={d.pickerHeading}
          label={d.searchLabel}
          topics={topics}
          exclude={linked.exclude}
          onPick={(topic) => void add(topic.id)}
          onClose={() => setPicking(false)}
        />
      )}
      {toast && <Toast toast={toast} />}
    </div>
  );
}
