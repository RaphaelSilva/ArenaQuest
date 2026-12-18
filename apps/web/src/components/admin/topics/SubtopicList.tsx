'use client';

import type { ActionMenuItem } from '@web/components/admin/ActionMenu';
import { useDict } from '@web/context/dict-context';
import type { TopicNode } from '@web/lib/admin-topics-api';
import { SubtopicRow } from './SubtopicRow';
import { childrenOf } from './topic-tree';
import { isArchivedTopic } from './use-archive-topic';
import type { SiblingReorder } from './use-sibling-reorder';

export type SubtopicListProps = {
  /** The topics to list, already in order (one parent's children, or the roots). */
  topics: readonly TopicNode[];
  /** The whole loaded list, read for each row's subtopic count. */
  nodes: readonly TopicNode[];
  /** The list's accessible name. */
  label: string;
  /** The row menu of one topic. */
  rowActions: (topic: TopicNode) => readonly ActionMenuItem[];
  /** Makes the live rows draggable among themselves (`useSiblingReorder`); omit for a fixed list. */
  reorder?: SiblingReorder;
  /** Drops the archived group — the per-device show-archived choice, off. */
  hideArchived?: boolean;
};

/**
 * Topics as rows, in order: the live ones first, then the archived ones as a
 * dimmed group of their own. Positions run through both groups, as shown.
 * With `reorder`, a live row can be dragged to another place among the live
 * ones; archived rows take no part.
 * It lists what it is given and reads nothing itself, so the same rows serve a
 * topic's children and the start screen's root list; `hideArchived` drops the
 * second group in both.
 */
export function SubtopicList({ topics, nodes, label, rowActions, reorder, hideArchived = false }: SubtopicListProps) {
  const dict = useDict();
  const d = dict.admin.topics.subtopics;
  const live = topics.filter((t) => !isArchivedTopic(t));
  const archived = hideArchived ? [] : topics.filter(isArchivedTopic);

  const row = (topic: TopicNode, position: number) => (
    <SubtopicRow
      key={topic.id}
      topic={topic}
      position={position}
      subtopicCount={childrenOf(nodes, topic.id).length}
      actions={rowActions(topic)}
      drag={reorder?.dragFor(topic)}
    />
  );

  return (
    <div data-testid="subtopic-list">
      {live.length > 0 && (
        <ol aria-label={label} className="border-t" style={{ borderColor: 'var(--aq-border)' }}>
          {live.map((topic, i) => row(topic, i + 1))}
        </ol>
      )}
      {archived.length > 0 && (
        <section aria-labelledby="subtopics-archived-heading" className={live.length > 0 ? 'mt-6' : ''}>
          <h3
            id="subtopics-archived-heading"
            className="mb-2 text-xs font-semibold uppercase tracking-wide"
            style={{ color: 'var(--aq-text3)' }}
          >
            {d.archivedGroup}
          </h3>
          <ol
            aria-labelledby="subtopics-archived-heading"
            className="border-t"
            style={{ borderColor: 'var(--aq-border)' }}
          >
            {archived.map((topic, i) => row(topic, live.length + i + 1))}
          </ol>
        </section>
      )}
    </div>
  );
}
