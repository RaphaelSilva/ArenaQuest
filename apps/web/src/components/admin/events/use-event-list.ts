'use client';

import { useCallback, useEffect, useState } from 'react';
import { useApiClient } from '@web/context/auth-context';
import type { AdminEvent } from '@web/lib/admin-events-api';

/** The API's page ceiling for `GET /admin/events`. */
const PAGE_SIZE = 100;

/**
 * The start screen's one list: every event, fetched a page of 100 at a time
 * until `total` is reached, once per mount and once per `reload()`. Search and
 * filter run over what this returns, never against the API. A failed load
 * keeps the events already shown and raises `failed`; `reload` never rejects.
 */
export function useEventList() {
  const client = useApiClient();
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    try {
      const all: AdminEvent[] = [];
      let offset = 0;
      for (;;) {
        const page = await client.adminEvents.list({ limit: PAGE_SIZE, offset });
        all.push(...page.data);
        offset += PAGE_SIZE;
        if (page.data.length === 0 || offset >= page.total) break;
      }
      setEvents(all);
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

  return { events, loading, failed, reload };
}
