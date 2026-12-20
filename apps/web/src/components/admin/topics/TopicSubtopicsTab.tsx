'use client';

import { Button } from '@web/components/design-system';
import { useAdminTopics } from '@web/context/admin-topic-context';
import { useDict } from '@web/context/dict-context';
import { ShowArchivedToggle } from '@web/components/admin/shared/ShowArchivedToggle';
import { SubtopicList } from './SubtopicList';
import { Toast, useToast } from '@web/components/admin/shared/Toast';
import { isArchivedTopic } from './use-archive-topic';
import { useShowArchived } from '@web/components/admin/shared/use-show-archived';
import { useSubtopicRows } from './use-subtopic-rows';

/**
 * The *Subtópicos* tab: the topic's children in order, each opened, renamed,
 * moved, reordered (drag, or up/down in its menu) and archived from its row,
 * and *Novo subtópico*, which appends one. Archived children come last,
 * unless the show-archived choice — shared with the start screen — hides
 * them. It reads the list the shell already loaded — the tab issues no
 * request to open.
 */
export function TopicSubtopicsTab() {
  const { topic, children, nodes } = useAdminTopics();
  const dict = useDict();
  const d = dict.admin.topics;
  const { toast, showToast } = useToast();
  const { actions, reorder, rowActions } = useSubtopicRows(showToast);
  const [showArchived] = useShowArchived();

  if (!topic) return null;

  return (
    <div className="flex min-w-0 flex-1 flex-col pb-6" data-testid="topic-subtopics">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold" style={{ color: 'var(--aq-text)' }}>
          {d.subtopics.heading(children.length)}
        </h2>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {children.some(isArchivedTopic) && <ShowArchivedToggle />}
          <Button type="button" variant="primary" size="md" className="min-h-11" onClick={() => actions.addSubtopic(topic.id)}>
            {d.actions.newSubtopic}
          </Button>
        </div>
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
        <SubtopicList
          topics={children}
          nodes={nodes}
          label={d.tabs.subtopics}
          rowActions={rowActions}
          reorder={reorder}
          hideArchived={!showArchived}
        />
      )}

      {actions.dialogs}
      {toast && <Toast toast={toast} />}
    </div>
  );
}
