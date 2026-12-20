'use client';

import { IdCopySection } from '@web/components/admin/shared/IdCopySection';
import { Toast, useToast } from '@web/components/admin/shared/Toast';
import { useAdminEvent } from '@web/context/admin-event-context';
import { useDict } from '@web/context/dict-context';
import { useHasRole } from '@web/hooks/use-auth';
import { ROLES } from '@arenaquest/shared/constants/roles';
import { EventArchiveSection } from './EventArchiveSection';
import { EventSlugSection } from './EventSlugSection';
import { EventStatusSection } from './EventStatusSection';

/**
 * The *Ajustes* tab: a list of sections — status, public address, the event
 * id, *Arquivar*. Status and archive save at once; the address has its own
 * save. A later setting is one more section.
 */
export function EventSettings() {
  const { event } = useAdminEvent();
  const dict = useDict();
  const d = dict.admin.events.settings;
  const canPublish = useHasRole(ROLES.ADMIN);
  const { toast, showToast } = useToast();

  if (!event) return null;

  return (
    <div className="flex min-w-0 flex-1 flex-col pb-6" data-testid="event-settings">
      <EventStatusSection event={event} canPublish={canPublish} showToast={showToast} />
      <EventSlugSection key={event.id} event={event} showToast={showToast} />
      <IdCopySection
        value={event.id}
        headingId="evs-id-heading"
        heading={d.idHeading}
        description={d.idHelp}
        copyLabel={d.copyId}
        copiedLabel={d.idCopied}
        copyFailedLabel={d.idCopyFailed}
        valueTestId="event-id-value"
      />
      <EventArchiveSection event={event} showToast={showToast} />
      {toast && <Toast toast={toast} />}
    </div>
  );
}
