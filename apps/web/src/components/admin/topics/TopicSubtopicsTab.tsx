'use client';

import type { ActionMenuItem } from '@web/components/admin/ActionMenu';
import { Button } from '@web/components/design-system';
import { useAdminTopics } from '@web/context/admin-topic-context';
import { useDict } from '@web/context/dict-context';
import type { TopicNode } from '@web/lib/admin-topics-api';
import { SubtopicList } from './SubtopicList';
import { Toast, useToast } from './Toast';
import { isArchivedTopic } from './use-archive-topic';
import { useTopicActions } from './use-topic-actions';

/**
 * The *Subtópicos* tab: the topic's children in order, each opened, renamed
 * and archived from its row, and *Novo subtópico*, which appends one. It reads
 * the list the shell already loaded — the tab issues no request to open.
 */
export function TopicSubtopicsTab() {
  const { topic, children, nodes } = useAdminTopics();
  const dict = useDict();
  const d = dict.admin.topics;
  const { toast, showToast } = useToast();
  const actions = useTopicActions(showToast);

  if (!topic) return null;

  // M33 Task 05 adds *Mover para…* here.
  const rowActions = (child: TopicNode): ActionMenuItem[] => [
    { key: 'rename', label: d.actions.rename, onSelect: () => actions.rename(child) },
    ...(isArchivedTopic(child)
      ? []
      : [{ key: 'archive', label: d.actions.archive, danger: true, onSelect: () => actions.archive(child) }]),
  ];

  return (
    <div className="flex min-w-0 flex-1 flex-col pb-6" data-testid="topic-subtopics">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold" style={{ color: 'var(--aq-text)' }}>
          {d.subtopics.heading(children.length)}
        </h2>
        <Button type="button" variant="primary" size="md" onClick={() => actions.addSubtopic(topic.id)}>
          {d.actions.newSubtopic}
        </Button>
      </div>

      {children.length === 0 ? (
        <p
          className="rounded-lg border border-dashed px-4 py-10 text-center text-sm"
          style={{ borderColor: 'var(--aq-border2)', color: 'var(--aq-text2)' }}
          data-testid="subtopics-empty"
        >
          {d.subtopics.empty}
        </p>
      ) : (
        <SubtopicList topics={children} nodes={nodes} label={d.tabs.subtopics} rowActions={rowActions} />
      )}

      {actions.dialogs}
      {toast && <Toast toast={toast} />}
    </div>
  );
}
