'use client';

import { useState, type ReactNode } from 'react';
import { useAdminTopics } from '@web/context/admin-topic-context';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import type { CreateTopicInput, TopicNode } from '@web/lib/admin-topics-api';
import { ConfirmDialog } from './ConfirmDialog';
import { CreateTopicModal } from './CreateTopicModal';
import { RenameTopicDialog } from './RenameTopicDialog';
import type { ShowToast } from './Toast';
import { useArchiveTopic } from './use-archive-topic';

export type TopicActions = {
  /** Opens *Renomear* for a topic. */
  rename: (topic: TopicNode) => void;
  /** Opens *Novo subtópico* under a parent; the child is created last. */
  addSubtopic: (parentId: string) => void;
  /** Asks, then archives a topic and its descendants. */
  archive: (topic: TopicNode) => void;
  /** The open dialog, if any — render it once, anywhere in the caller. */
  dialogs: ReactNode;
};

/**
 * The actions a topic offers from a menu — the shell's, or a subtopic row's —
 * with the dialogs they open. One place, so the two menus cannot drift; a
 * later action (*Mover para…*, M33 Task 05) is one more entry here.
 */
export function useTopicActions(showToast: ShowToast): TopicActions {
  const client = useApiClient();
  const { refresh } = useAdminTopics();
  const dict = useDict();
  const d = dict.admin.topics;

  const [renameTarget, setRenameTarget] = useState<TopicNode | null>(null);
  const [createParentId, setCreateParentId] = useState<string | null>(null);
  const archive = useArchiveTopic(showToast);

  async function handleCreate(data: CreateTopicInput) {
    await client.adminTopics.create(data);
    await refresh();
    showToast(d.toast.topicCreated, 'success');
  }

  return {
    rename: setRenameTarget,
    addSubtopic: setCreateParentId,
    archive: archive.request,
    dialogs: (
      <>
        {renameTarget && (
          <RenameTopicDialog
            key={renameTarget.id}
            topic={renameTarget}
            onClose={() => setRenameTarget(null)}
            showToast={showToast}
          />
        )}
        {createParentId && (
          <CreateTopicModal
            parentId={createParentId}
            onSubmit={handleCreate}
            onClose={() => setCreateParentId(null)}
          />
        )}
        {archive.target && (
          <ConfirmDialog message={archive.message} onConfirm={archive.confirm} onCancel={archive.cancel} />
        )}
      </>
    ),
  };
}
