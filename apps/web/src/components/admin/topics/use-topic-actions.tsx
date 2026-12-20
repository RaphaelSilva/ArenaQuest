'use client';

import { useState, type ReactNode } from 'react';
import { useAdminTopics } from '@web/context/admin-topic-context';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import type { CreateTopicInput, TopicNode } from '@web/lib/admin-topics-api';
import { ConfirmDialog } from '@web/components/admin/shared/ConfirmDialog';
import { CreateTopicModal } from './CreateTopicModal';
import { MoveTopicDialog } from './MoveTopicDialog';
import { RenameTopicDialog } from './RenameTopicDialog';
import type { ShowToast } from '@web/components/admin/shared/Toast';
import { useArchiveTopic } from './use-archive-topic';

export type TopicActions = {
  /** Opens *Renomear* for a topic. */
  rename: (topic: TopicNode) => void;
  /** Opens *Novo subtópico* under a parent; the child is created last. */
  addSubtopic: (parentId: string) => void;
  /** Opens *Mover para…* for a topic. */
  move: (topic: TopicNode) => void;
  /** Asks, then archives a topic and its descendants. */
  archive: (topic: TopicNode) => void;
  /** The open dialog, if any — render it once, anywhere in the caller. */
  dialogs: ReactNode;
};

/**
 * The actions a topic offers from a menu — the shell's, or a subtopic row's —
 * with the dialogs they open. One place, so the two menus cannot drift.
 */
export function useTopicActions(showToast: ShowToast): TopicActions {
  const client = useApiClient();
  const { refresh } = useAdminTopics();
  const dict = useDict();
  const d = dict.admin.topics;

  const [renameTarget, setRenameTarget] = useState<TopicNode | null>(null);
  const [moveTarget, setMoveTarget] = useState<TopicNode | null>(null);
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
    move: setMoveTarget,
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
        {moveTarget && (
          <MoveTopicDialog
            key={moveTarget.id}
            topic={moveTarget}
            onClose={() => setMoveTarget(null)}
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
