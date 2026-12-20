'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { ROLES } from '@arenaquest/shared/constants/roles';
import { TasksStart } from '@web/components/admin/tasks/TasksStart';
import { Spinner } from '@web/components/spinner';
import { useAuth, useHasRole } from '@web/hooks/use-auth';

// ---------------------------------------------------------------------------
// Page — RBAC guard around the start screen
// ---------------------------------------------------------------------------

export default function AdminTasksPage() {
  const router = useRouter();
  const { isLoading: authLoading } = useAuth();
  const canAccess = useHasRole(ROLES.ADMIN, ROLES.CONTENT_CREATOR);

  useEffect(() => {
    if (!authLoading && !canAccess) {
      router.replace('/dashboard');
    }
  }, [authLoading, canAccess, router]);

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner className="h-8 w-8 text-zinc-600" />
      </div>
    );
  }

  // The list is requested only for a role allowed to read it.
  if (!canAccess) return null;

  return <TasksStart />;
}
