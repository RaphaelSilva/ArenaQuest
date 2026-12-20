'use client';

export const runtime = 'edge';

import { EventSettings } from '@web/components/admin/events/EventSettings';

/** `/admin/events/{id}/settings` — the *Ajustes* tab. */
export default function AdminEventSettingsPage() {
  return <EventSettings />;
}
