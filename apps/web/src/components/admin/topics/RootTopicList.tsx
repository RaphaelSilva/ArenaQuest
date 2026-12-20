'use client';

import { useAdminTopics } from '@web/context/admin-topic-context';
import { useDict } from '@web/context/dict-context';
import { ShowArchivedToggle } from '@web/components/admin/shared/ShowArchivedToggle';
import { SubtopicList } from './SubtopicList';
import { Toast, useToast } from '@web/components/admin/shared/Toast';
import { childrenOf } from './topic-tree';
import { isArchivedTopic } from './use-archive-topic';
import { useShowArchived } from '@web/components/admin/shared/use-show-archived';
import { useSubtopicRows } from './use-subtopic-rows';

/**
 * *Tópicos raiz*: the roots in order, as the same rows *Subtópicos* lists a
 * topic's children with — same menu, same drag. A root has no parent page, so
 * this is where roots are reordered, renamed, moved and archived. Archived
 * roots come after the live ones, dimmed, unless the toggle hides them.
 */
export function RootTopicList() {
  const { nodes } = useAdminTopics();
  const dict = useDict();
  const d = dict.admin.topics;
  const { toast, showToast } = useToast();
  const { actions, reorder, rowActions } = useSubtopicRows(showToast);
  const [showArchived] = useShowArchived();
  const roots = childrenOf(nodes, null);

  return (
    <section aria-labelledby="topics-roots-heading" className="min-w-0" data-testid="root-topics">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3">
        <h2 id="topics-roots-heading" className="text-sm font-semibold" style={{ color: 'var(--aq-text)' }}>
          {d.start.rootsHeading}
        </h2>
        {roots.some(isArchivedTopic) && <ShowArchivedToggle />}
      </div>
      <SubtopicList
        topics={roots}
        nodes={nodes}
        label={d.start.rootsHeading}
        rowActions={rowActions}
        reorder={reorder}
        hideArchived={!showArchived}
      />
      {actions.dialogs}
      {toast && <Toast toast={toast} />}
    </section>
  );
}
