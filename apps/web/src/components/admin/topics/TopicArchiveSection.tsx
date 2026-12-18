'use client';

import { useState } from 'react';
import { Button } from '@web/components/design-system';
import { useAdminTopics } from '@web/context/admin-topic-context';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import type { TopicNode } from '@web/lib/admin-topics-api';
import { ConfirmDialog } from './ConfirmDialog';
import { SettingsSection } from './SettingsSection';
import type { ShowToast } from './Toast';

type TopicArchiveSectionProps = {
  topic: TopicNode;
  /** Called once the archive was accepted and the list re-read. */
  onArchived: () => void;
  showToast: ShowToast;
};

/**
 * *Arquivar*: today's confirmation (descendants are archived too), one
 * `DELETE /admin/topics/{id}`, then a list refresh — the operator stays on the
 * topic, which now shows as archived. One-way: an archived topic is offered no
 * button at all.
 */
export function TopicArchiveSection({ topic, onArchived, showToast }: TopicArchiveSectionProps) {
  const client = useApiClient();
  const { refresh } = useAdminTopics();
  const dict = useDict();
  const d = dict.admin.topics;
  const [confirming, setConfirming] = useState(false);
  const [archiving, setArchiving] = useState(false);

  const archived = topic.archived || topic.status === 'archived';

  async function handleArchive() {
    if (archiving) return;
    setConfirming(false);
    setArchiving(true);
    try {
      await client.adminTopics.archive(topic.id);
      await refresh();
      onArchived();
      showToast(d.toast.topicArchived, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : d.toast.failedArchive, 'error');
    } finally {
      setArchiving(false);
    }
  }

  return (
    <SettingsSection
      headingId="ts-archive-heading"
      heading={d.settings.archiveHeading}
      description={d.settings.archiveHelp}
    >
      {archived ? (
        <p className="text-sm font-medium" style={{ color: 'var(--aq-text2)' }}>{d.settings.archivedNotice}</p>
      ) : (
        <Button
          type="button"
          variant="danger"
          size="md"
          disabled={archiving}
          isLoading={archiving}
          onClick={() => setConfirming(true)}
        >
          {d.archiveButton}
        </Button>
      )}
      {confirming && (
        <ConfirmDialog
          message={d.confirm.archiveMessage(topic.title)}
          onConfirm={handleArchive}
          onCancel={() => setConfirming(false)}
        />
      )}
    </SettingsSection>
  );
}
