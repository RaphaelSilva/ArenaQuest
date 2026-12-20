'use client';

export const runtime = 'edge';

import { EventContentForm } from '@web/components/admin/events/EventContentForm';
import { EventLegacySections } from '@web/components/admin/events/EventLegacySections';
import { useHasRole } from '@web/hooks/use-auth';
import { ROLES } from '@arenaquest/shared/constants/roles';

/**
 * `/admin/events/{id}` — always the *Conteúdo* tab (the base address never
 * redirects). Below it, until Task 04 gives them a tab, the sections not
 * moved yet keep rendering.
 */
export default function AdminEventContentPage() {
  const canPublish = useHasRole(ROLES.ADMIN);

  return (
    <>
      <EventContentForm />
      <EventLegacySections canPublish={canPublish} />
    </>
  );
}
