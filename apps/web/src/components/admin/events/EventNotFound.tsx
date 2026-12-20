'use client';

import { NotFoundState } from '@web/components/admin/shared/NotFoundState';
import { useDict } from '@web/context/dict-context';
import { adminEventHref } from './AdminEventTabs';

type EventNotFoundProps = {
  /** The load failure's message; when set it replaces the not-found copy. */
  error?: string;
};

/**
 * What `/admin/events/{id}` shows when the id matches no event — or when the
 * event could not be loaded — with the way back to the start screen.
 */
export function EventNotFound({ error = '' }: EventNotFoundProps) {
  const dict = useDict();
  const d = dict.admin.events.notFound;

  return (
    <NotFoundState
      title={d.title}
      message={d.message}
      backHref={adminEventHref(null)}
      backLabel={d.backLink}
      error={error}
      testId="admin-event-not-found"
    />
  );
}
