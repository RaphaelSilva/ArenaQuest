'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import { AdminTasksApiError, type TaskDetail } from '@web/lib/admin-tasks-api';
import type { TopicNode } from '@web/lib/admin-topics-api';

/** What every tab of `/admin/tasks/{id}` reads: the one loaded task and the topic list. */
export type AdminTaskContextValue = {
  /** The task `GET /admin/tasks/{id}` returned, or `null` while loading, on a miss or on a failure. */
  task: TaskDetail | null;
  /** Every topic `GET /admin/topics` returned, flat. */
  topics: TopicNode[];
  /** `true` until the first load settles. */
  loading: boolean;
  /** `true` when the id matches no task. */
  notFound: boolean;
  /** The load-failure message, or `''`. A miss is `notFound`, not an error. */
  error: string;
  /** Re-reads the task and the topic list; resolves once both settled (it never rejects). */
  refresh: () => Promise<void>;
};

const AdminTaskContext = createContext<AdminTaskContextValue | null>(null);

type AdminTaskProviderProps = {
  taskId: string;
  children: ReactNode;
};

/**
 * Owns the task shown by the shell: one `GET /admin/tasks/{id}` and one
 * `GET /admin/topics` per mount, and one of each per `refresh()`. Mount it
 * only for a session allowed to read them — it does not check a role itself.
 * A failed refresh keeps the task already shown.
 */
export function AdminTaskProvider({ taskId, children }: AdminTaskProviderProps) {
  const client = useApiClient();
  const dict = useDict();
  const failedLoad = dict.admin.tasks.errors.failedLoadDetail;

  const [task, setTask] = useState<TaskDetail | null>(null);
  const [topics, setTopics] = useState<TopicNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    setError('');
    try {
      const [detail, topicList] = await Promise.all([
        client.adminTasks.getById(taskId),
        client.adminTopics.list(),
      ]);
      setTask(detail);
      setTopics(topicList);
      setNotFound(false);
    } catch (err) {
      // 404: no such task. 400: the id is not even an id (the route validates
      // its one parameter) — the address matches no task either way.
      if (err instanceof AdminTasksApiError && (err.status === 404 || err.status === 400)) {
        setTask(null);
        setNotFound(true);
      } else {
        setError(failedLoad);
      }
    } finally {
      setLoading(false);
    }
  }, [client, taskId, failedLoad]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const value = useMemo<AdminTaskContextValue>(
    // A task of another id is never served: the layout remounts per id, this is the belt.
    () => ({ task: task && task.id === taskId ? task : null, topics, loading, notFound, error, refresh }),
    [task, taskId, topics, loading, notFound, error, refresh],
  );

  return <AdminTaskContext.Provider value={value}>{children}</AdminTaskContext.Provider>;
}

export function useAdminTask(): AdminTaskContextValue {
  const value = useContext(AdminTaskContext);
  if (!value) throw new Error('useAdminTask must be used within an AdminTaskProvider');
  return value;
}
