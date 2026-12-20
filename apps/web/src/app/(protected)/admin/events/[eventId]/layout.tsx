'use client';

export const runtime = 'edge';

import { use, useEffect, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { ROLES } from '@arenaquest/shared/constants/roles';
import { EventShell } from '@web/components/admin/events/EventShell';
import { Spinner } from '@web/components/spinner';
import { AdminEventProvider } from '@web/context/admin-event-context';
import { useAuth, useHasRole } from '@web/hooks/use-auth';

type AdminEventLayoutProps = {
  params: Promise<{ eventId: string }>;
  children: ReactNode;
};

/**
 * `/admin/events/{id}` and its tab routes. Same access rule as the event list —
 * `admin` and `content_creator`, anyone else is sent to the dashboard — then
 * one `GET /admin/events/{id}` and one `GET /admin/topics` for the shell and
 * every tab under it.
 */
export default function AdminEventLayout({ params, children }: AdminEventLayoutProps) {
  const { eventId: id } = use(params);
  const router = useRouter();
  const { isLoading: authLoading } = useAuth();
  const canAccess = useHasRole(ROLES.ADMIN, ROLES.CONTENT_CREATOR);

  useEffect(() => {
    if (!authLoading && !canAccess) {
      router.replace('/dashboard');
    }
  }, [authLoading, canAccess, router]);

  const authSpinner = (
    <div className="flex flex-1 items-center justify-center">
      <Spinner className="h-8 w-8 text-zinc-600" />
    </div>
  );

  // The provider is mounted only for a session allowed to read the task.
  if (!canAccess) return authLoading ? authSpinner : null;

  // Keyed on the id: another task is another mount, never a stale one.
  return (
    <AdminEventProvider key={id} eventId={id}>
      {authLoading ? authSpinner : <EventShell>{children}</EventShell>}
    </AdminEventProvider>
  );
}
