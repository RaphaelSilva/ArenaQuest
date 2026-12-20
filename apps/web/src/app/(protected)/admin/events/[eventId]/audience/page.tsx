'use client';

export const runtime = 'edge';

import { EventAudienceForm } from '@web/components/admin/events/EventAudienceForm';

/** `/admin/events/{id}/audience` — the *Público* tab. */
export default function AdminEventAudiencePage() {
  return <EventAudienceForm />;
}
