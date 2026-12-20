'use client';

export const runtime = 'edge';

import { EventContentForm } from '@web/components/admin/events/EventContentForm';

/** `/admin/events/{id}` — always the *Conteúdo* tab (the base address never redirects). */
export default function AdminEventContentPage() {
  return <EventContentForm />;
}
