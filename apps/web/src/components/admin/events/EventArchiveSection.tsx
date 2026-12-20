'use client';

import { ConfirmDialog } from '@web/components/admin/shared/ConfirmDialog';
import { SettingsSection } from '@web/components/admin/shared/SettingsSection';
import type { ShowToast } from '@web/components/admin/shared/Toast';
import { Button } from '@web/components/design-system';
import { useAdminEvent } from '@web/context/admin-event-context';
import { useDict } from '@web/context/dict-context';
import type { AdminEvent } from '@web/lib/admin-events-api';
import { useArchiveEvent } from './use-archive-event';

/**
 * *Arquivar*: asks first, then one `PATCH { status: 'archived' }`. An archived
 * event is offered no button; it comes back through *Status*.
 */
export function EventArchiveSection({ event, showToast }: { event: AdminEvent; showToast: ShowToast }) {
  const dict = useDict();
  const d = dict.admin.events;
  const { replace } = useAdminEvent();
  const archive = useArchiveEvent(showToast, replace);

  return (
    <SettingsSection headingId="evs-archive-heading" heading={d.settings.archiveHeading} description={d.settings.archiveHelp}>
      {event.status === 'archived' ? (
        <p className="text-sm font-medium" style={{ color: 'var(--aq-text2)' }}>{d.settings.archivedNotice}</p>
      ) : (
        <Button
          type="button"
          variant="danger"
          size="md"
          className="min-h-11"
          disabled={archive.archiving}
          isLoading={archive.archiving}
          onClick={() => archive.request(event)}
        >
          {d.publish.archiveButton}
        </Button>
      )}
      {archive.target && (
        <ConfirmDialog message={archive.message} onConfirm={archive.confirm} onCancel={archive.cancel} />
      )}
    </SettingsSection>
  );
}
