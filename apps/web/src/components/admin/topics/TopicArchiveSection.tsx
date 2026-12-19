'use client';

import { Button } from '@web/components/design-system';
import { useDict } from '@web/context/dict-context';
import type { TopicNode } from '@web/lib/admin-topics-api';
import { ConfirmDialog } from '@web/components/admin/shared/ConfirmDialog';
import { SettingsSection } from '@web/components/admin/shared/SettingsSection';
import type { ShowToast } from '@web/components/admin/shared/Toast';
import { isArchivedTopic, useArchiveTopic } from './use-archive-topic';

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
  const dict = useDict();
  const d = dict.admin.topics;
  const archive = useArchiveTopic(showToast, onArchived);

  return (
    <SettingsSection
      headingId="ts-archive-heading"
      heading={d.settings.archiveHeading}
      description={d.settings.archiveHelp}
    >
      {isArchivedTopic(topic) ? (
        <p className="text-sm font-medium" style={{ color: 'var(--aq-text2)' }}>{d.settings.archivedNotice}</p>
      ) : (
        <Button
          type="button"
          variant="danger"
          size="md"
          className="min-h-11"
          disabled={archive.archiving}
          isLoading={archive.archiving}
          onClick={() => archive.request(topic)}
        >
          {d.archiveButton}
        </Button>
      )}
      {archive.target && (
        <ConfirmDialog message={archive.message} onConfirm={archive.confirm} onCancel={archive.cancel} />
      )}
    </SettingsSection>
  );
}
