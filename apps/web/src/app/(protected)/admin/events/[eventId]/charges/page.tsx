'use client';

export const runtime = 'edge';

import { EventNotFound } from '@web/components/admin/events/EventNotFound';
import { useAdminEvent } from '@web/context/admin-event-context';
import { useHasRole } from '@web/hooks/use-auth';
import { ROLES } from '@arenaquest/shared/constants/roles';
import { EventChargesPanel } from '../event-charges-panel';

/**
 * `/admin/events/{id}/charges` — read-only and `admin` only: the billing API
 * is ADMIN-guarded. Anyone else gets the shared not-found state, and the panel
 * (the only caller of `adminBilling`) is never mounted.
 */
export default function AdminEventChargesPage() {
  const { event } = useAdminEvent();
  const isAdmin = useHasRole(ROLES.ADMIN);

  if (!isAdmin) return <EventNotFound />;
  if (!event) return null;
  return (
    <div className="pb-6">
      <EventChargesPanel eventId={event.id} />
    </div>
  );
}
