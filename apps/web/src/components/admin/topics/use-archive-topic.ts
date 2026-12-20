'use client';

import { useState } from 'react';
import { useAdminTopics } from '@web/context/admin-topic-context';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import type { TopicNode } from '@web/lib/admin-topics-api';
import type { ShowToast } from '@web/components/admin/shared/Toast';

/** A topic that is archived, by either field the list carries. */
export function isArchivedTopic(topic: Pick<TopicNode, 'archived' | 'status'>): boolean {
  return topic.archived || topic.status === 'archived';
}

/**
 * *Arquivar*, wherever it is offered (the *Ajustes* tab, the topic actions
 * menu, a subtopic row): `request` asks, `confirm` issues one
 * `DELETE /admin/topics/{id}` and re-reads the list, `cancel` drops the
 * question. The caller renders the `ConfirmDialog` while `target` is set, with
 * `message` — the descendants warning.
 */
export function useArchiveTopic(showToast: ShowToast, onArchived?: (topic: TopicNode) => void) {
  const client = useApiClient();
  const { refresh } = useAdminTopics();
  const dict = useDict();
  const d = dict.admin.topics;
  const [target, setTarget] = useState<TopicNode | null>(null);
  const [archiving, setArchiving] = useState(false);

  async function confirm() {
    if (!target || archiving) return;
    const topic = target;
    setTarget(null);
    setArchiving(true);
    try {
      await client.adminTopics.archive(topic.id);
      await refresh();
      onArchived?.(topic);
      showToast(d.toast.topicArchived, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : d.toast.failedArchive, 'error');
    } finally {
      setArchiving(false);
    }
  }

  return {
    /** The topic being asked about, or `null`. */
    target,
    /** The confirmation text for `target`. */
    message: target ? d.confirm.archiveMessage(target.title) : '',
    archiving,
    request: setTarget,
    cancel: () => setTarget(null),
    confirm,
  };
}
