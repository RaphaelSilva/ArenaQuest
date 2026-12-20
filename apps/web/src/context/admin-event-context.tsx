'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import type { AdminEvent } from '@web/lib/admin-events-api';

/** What every tab of `/admin/events/{id}` reads: the one loaded event. */
export type AdminEventContextValue = {
  /** The event the lookup found, or `null` while loading, on a miss or on a failure. */
  event: AdminEvent | null;
  /** `true` until the first load settles. */
  loading: boolean;
  /** The load-failure message, or `''`. A miss is `event === null` with no error. */
  error: string;
  /** Looks the event up again (pages the admin list); resolves once settled, never rejects. */
  refresh: () => Promise<void>;
  /** Swaps in the event a write returned, so no new lookup is needed. */
  replace: (event: AdminEvent) => void;
};

const AdminEventContext = createContext<AdminEventContextValue | null>(null);

type AdminEventProviderProps = {
  eventId: string;
  children: ReactNode;
};

/**
 * Owns the event shown by the shell: one `findById` per mount and one per
 * `refresh()`. A write that returns the event hands it to `replace` instead of
 * searching again. Mount it only for a session allowed to read the events —
 * it does not check a role itself. A failed refresh keeps the event shown.
 */
export function AdminEventProvider({ eventId, children }: AdminEventProviderProps) {
  const client = useApiClient();
  const dict = useDict();
  const failedLoad = dict.admin.events.list.errorLoading;

  const [event, setEvent] = useState<AdminEvent | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    setError('');
    try {
      setEvent(await client.adminEvents.findById(eventId));
    } catch {
      setError(failedLoad);
    } finally {
      setLoading(false);
    }
  }, [client, eventId, failedLoad]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const replace = useCallback((next: AdminEvent) => setEvent(next), []);

  const value = useMemo<AdminEventContextValue>(
    // An event of another id is never served: the layout remounts per id, this is the belt.
    () => ({ event: event && event.id === eventId ? event : null, loading, error, refresh, replace }),
    [event, eventId, loading, error, refresh, replace],
  );

  return <AdminEventContext.Provider value={value}>{children}</AdminEventContext.Provider>;
}

export function useAdminEvent(): AdminEventContextValue {
  const value = useContext(AdminEventContext);
  if (!value) throw new Error('useAdminEvent must be used within an AdminEventProvider');
  return value;
}
