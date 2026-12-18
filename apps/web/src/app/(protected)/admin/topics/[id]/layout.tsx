'use client';

export const runtime = 'edge';

import { use, useEffect, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { ROLES } from '@arenaquest/shared/constants/roles';
import { RecentTopicRecorder } from '@web/components/admin/topics/RecentTopicRecorder';
import { TopicShell } from '@web/components/admin/topics/TopicShell';
import { Spinner } from '@web/components/spinner';
import { AdminTopicProvider } from '@web/context/admin-topic-context';
import { useAuth, useHasRole } from '@web/hooks/use-auth';

type AdminTopicLayoutProps = {
  params: Promise<{ id: string }>;
  children: ReactNode;
};

/**
 * `/admin/topics/{id}` and its tab routes. Same access rule as the start screen —
 * `admin` and `content_creator`, anyone else is sent to the dashboard — then
 * one `GET /admin/topics` for the shell and every tab under it.
 */
export default function AdminTopicLayout({ params, children }: AdminTopicLayoutProps) {
  const { id } = use(params);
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

  // The provider is mounted only for a session allowed to read the list.
  if (!canAccess) return authLoading ? authSpinner : null;

  return (
    <AdminTopicProvider topicId={id}>
      <RecentTopicRecorder />
      {authLoading ? authSpinner : <TopicShell>{children}</TopicShell>}
    </AdminTopicProvider>
  );
}
