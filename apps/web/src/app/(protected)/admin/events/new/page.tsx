'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { ROLES } from '@arenaquest/shared/constants/roles';
import { EventsStart } from '@web/components/admin/events/EventsStart';
import { Spinner } from '@web/components/spinner';
import { useAuth, useHasRole } from '@web/hooks/use-auth';

export const runtime = 'edge';

/**
 * `/admin/events/new`: the start screen with the create dialog already open.
 */
export default function NewAdminEventPage() {
  const router = useRouter();
  const { isLoading: authLoading } = useAuth();
  const canAccess = useHasRole(ROLES.ADMIN, ROLES.CONTENT_CREATOR);

  useEffect(() => {
    if (!authLoading && !canAccess) router.replace('/dashboard');
  }, [authLoading, canAccess, router]);

  if (authLoading) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Spinner className="h-8 w-8 text-zinc-400" />
      </div>
    );
  }

  // The list is requested only for a role allowed to read it.
  if (!canAccess) return null;

  return <EventsStart createOpen />;
}
