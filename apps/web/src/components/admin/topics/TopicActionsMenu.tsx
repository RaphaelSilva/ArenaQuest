'use client';

import { ActionMenu, type ActionMenuItem } from '@web/components/admin/ActionMenu';
import { useDict } from '@web/context/dict-context';
import type { TopicNode } from '@web/lib/admin-topics-api';
import { Toast, useToast } from '@web/components/admin/shared/Toast';
import { isArchivedTopic } from './use-archive-topic';
import { useTopicActions } from './use-topic-actions';

/**
 * The shell's menu for the topic itself: *Renomear*, *Novo subtópico*,
 * *Mover para…*, *Arquivar* and *Copiar ID*. An archived topic is offered
 * neither a move (it takes no part in ordering) nor *Arquivar* (it is one-way).
 */
export function TopicActionsMenu({ topic }: { topic: TopicNode }) {
  const dict = useDict();
  const d = dict.admin.topics;
  const { toast, showToast } = useToast();
  const actions = useTopicActions(showToast);

  async function copyId() {
    try {
      await navigator.clipboard.writeText(topic.id);
      showToast(d.settings.idCopied, 'success');
    } catch {
      showToast(d.settings.idCopyFailed, 'error');
    }
  }

  const items: ActionMenuItem[] = [
    { key: 'rename', label: d.actions.rename, onSelect: () => actions.rename(topic) },
    { key: 'new-subtopic', label: d.actions.newSubtopic, onSelect: () => actions.addSubtopic(topic.id) },
    ...(isArchivedTopic(topic)
      ? []
      : [
          { key: 'move', label: d.actions.move, onSelect: () => actions.move(topic) },
          { key: 'archive', label: d.actions.archive, danger: true, onSelect: () => actions.archive(topic) },
        ]),
    { key: 'copy-id', label: d.actions.copyId, onSelect: () => void copyId() },
  ];

  return (
    <>
      <ActionMenu label={d.actions.menuLabel} items={items} className="ml-auto" />
      {actions.dialogs}
      {toast && <Toast toast={toast} />}
    </>
  );
}
