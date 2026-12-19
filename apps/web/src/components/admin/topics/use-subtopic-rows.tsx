'use client';

import type { ActionMenuItem } from '@web/components/admin/ActionMenu';
import { useDict } from '@web/context/dict-context';
import type { TopicNode } from '@web/lib/admin-topics-api';
import type { ShowToast } from '@web/components/admin/shared/Toast';
import { isArchivedTopic } from './use-archive-topic';
import { useSiblingReorder, type SiblingReorder } from './use-sibling-reorder';
import { useTopicActions, type TopicActions } from './use-topic-actions';

export type SubtopicRows = {
  /** The topic actions and their dialogs — render `actions.dialogs` once. */
  actions: TopicActions;
  /** Hand it to `SubtopicList` to make the live rows draggable. */
  reorder: SiblingReorder;
  /** The menu of one row. */
  rowActions: (topic: TopicNode) => ActionMenuItem[];
};

/**
 * Everything a list of topic rows needs, for any group of siblings — a
 * topic's children in *Subtópicos*, or the roots on the start screen: the row
 * menu (*Renomear*, *Mover para…*, *Mover para cima*, *Mover para baixo*,
 * *Arquivar*; an archived row keeps *Renomear* alone) and the drag reorder.
 * Up and down are disabled on the first and last live sibling.
 */
export function useSubtopicRows(showToast: ShowToast): SubtopicRows {
  const dict = useDict();
  const d = dict.admin.topics;
  const actions = useTopicActions(showToast);
  const reorder = useSiblingReorder(showToast);

  const rowActions = (topic: TopicNode): ActionMenuItem[] => [
    { key: 'rename', label: d.actions.rename, onSelect: () => actions.rename(topic) },
    ...(isArchivedTopic(topic)
      ? []
      : [
          { key: 'move', label: d.actions.move, onSelect: () => actions.move(topic) },
          {
            key: 'move-up',
            label: d.actions.moveUp,
            disabled: !reorder.canMoveUp(topic),
            onSelect: () => reorder.moveUp(topic),
          },
          {
            key: 'move-down',
            label: d.actions.moveDown,
            disabled: !reorder.canMoveDown(topic),
            onSelect: () => reorder.moveDown(topic),
          },
          { key: 'archive', label: d.actions.archive, danger: true, onSelect: () => actions.archive(topic) },
        ]),
  ];

  return { actions, reorder, rowActions };
}
