'use client';

export const runtime = 'edge';

import { EventContentForm } from '@web/components/admin/events/EventContentForm';
import { EventLegacySections } from '@web/components/admin/events/EventLegacySections';
import { useAdminEvent } from '@web/context/admin-event-context';
import { useHasRole } from '@web/hooks/use-auth';
import { ROLES } from '@arenaquest/shared/constants/roles';
import { EventChargesPanel } from './event-charges-panel';

/**
 * `/admin/events/{id}` — always the *Conteúdo* tab (the base address never
 * redirects). Below it, until Tasks 02–04 give them a tab, the sections not
 * moved yet keep rendering.
 */
export default function AdminEventContentPage() {
  const { event } = useAdminEvent();
  const canPublish = useHasRole(ROLES.ADMIN);

  return (
    <>
      <EventContentForm />
      <EventLegacySections canPublish={canPublish} />
      {/* Read-only, and admins only: the billing API is ADMIN-guarded. */}
      {event && canPublish && <EventChargesPanel eventId={event.id} />}
    </>
  );
}
