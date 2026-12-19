'use client';

import { useCallback, useEffect, useState } from 'react';
import { useApiClient } from '@web/context/auth-context';
import type { Task } from '@web/lib/admin-tasks-api';

/**
 * The start screen's one list: a `GET /admin/tasks` per mount and one per
 * `reload()` — which the screen calls after each write, never per keystroke or
 * filter. A failed reload keeps the tasks already shown and raises `failed`;
 * `reload` never rejects.
 */
export function useTaskList() {
  const client = useApiClient();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    try {
      setTasks(await client.adminTasks.list());
      setFailed(false);
    } catch {
      // The API's error is a code, never shown raw: the screen words it.
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { tasks, loading, failed, reload };
}
