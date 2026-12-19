'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { ROLES } from '@arenaquest/shared/constants/roles';
import { TopicsStart } from '@web/components/admin/topics/TopicsStart';
import { Spinner } from '@web/components/spinner';
import { AdminTopicProvider } from '@web/context/admin-topic-context';
import { useAuth, useHasRole } from '@web/hooks/use-auth';

// ---------------------------------------------------------------------------
// Page — RBAC guard, then the topic list provider around the screen
// ---------------------------------------------------------------------------

export default function AdminTopicsPage() {
  const router = useRouter();
  const { isLoading: authLoading } = useAuth();
  const canAccess = useHasRole(ROLES.ADMIN, ROLES.CONTENT_CREATOR);

  useEffect(() => {
    if (!authLoading && !canAccess) {
      router.replace('/dashboard');
    }
  }, [authLoading, canAccess, router]);

  const authSpinner = (
    <div className="flex min-h-screen items-center justify-center">
      <Spinner className="h-8 w-8 text-zinc-600" />
    </div>
  );

  // The list is requested as soon as the role allows it — also while the
  // session is still settling — so the provider wraps the spinner too.
  if (!canAccess) return authLoading ? authSpinner : null;

  return (
    <AdminTopicProvider>
      {authLoading ? authSpinner : <TopicsStart />}
    </AdminTopicProvider>
  );
}
