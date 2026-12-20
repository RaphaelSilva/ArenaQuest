'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@web/components/design-system';
import { Spinner } from '@web/components/spinner';
import { useDict } from '@web/context/dict-context';
import type { AdminEvent } from '@web/lib/admin-events-api';
import { CreateEventDialog } from './CreateEventDialog';
import { EventFilters, type EventStatusFilter } from './EventFilters';
import { EventList } from './EventList';
import { useEventList } from './use-event-list';

type EventsStartProps = {
  /** `/admin/events/new` lands here with the create dialog already open. */
  createOpen?: boolean;
};

/**
 * The start screen, `/admin/events`: a search and a status filter over every
 * event, the events as rows that open the event and carry a menu, and *Novo
 * evento*, which asks for a title, a start and a timezone and opens the draft
 * it creates. One list load per mount and per write.
 */
export function EventsStart({ createOpen = false }: EventsStartProps) {
  const router = useRouter();
  const { events, loading, failed, reload } = useEventList();
  const dict = useDict();
  const d = dict.admin.events;
  const [showCreate, setShowCreate] = useState(createOpen);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<EventStatusFilter>('all');

  function closeCreate() {
    setShowCreate(false);
    // Leaving the dialog on `/new` returns to the start screen's own address.
    if (createOpen) router.replace('/admin/events');
  }

  const newEventButton = (
    <Button type="button" variant="primary" size="md" className="min-h-11 flex-shrink-0" onClick={() => setShowCreate(true)}>
      {d.list.newButton}
    </Button>
  );
  const hasEvents = events.length > 0;

  let body;
  if (loading) {
    body = (
      <div className="flex flex-1 items-center justify-center py-16" role="status" aria-label={d.list.loading}>
        <Spinner className="h-8 w-8 text-zinc-600" />
      </div>
    );
  } else if (!hasEvents && failed) {
    // A failed load is not an empty tenant: it offers a retry, never "create the first one".
    body = (
      <div className="flex flex-col items-center gap-3 py-16 text-center" data-testid="events-start-error">
        <p className="text-sm font-medium" style={{ color: 'var(--aq-text)' }}>{d.list.errorTitle}</p>
        <p role="alert" className="text-sm" style={{ color: 'var(--aq-error)' }}>{d.list.errorLoading}</p>
        <Button type="button" variant="secondary" size="md" className="min-h-11" onClick={() => void reload()}>
          {d.list.retry}
        </Button>
      </div>
    );
  } else if (!hasEvents) {
    body = (
      <div
        className="flex flex-col items-center gap-4 rounded-lg border border-dashed px-4 py-12 text-center"
        style={{ borderColor: 'var(--aq-border2)' }}
        data-testid="events-start-empty"
      >
        <p className="text-sm font-medium" style={{ color: 'var(--aq-text)' }}>{d.list.emptyTitle}</p>
        <p className="text-sm" style={{ color: 'var(--aq-text2)' }}>{d.list.empty}</p>
        {newEventButton}
      </div>
    );
  } else {
    body = (
      <>
        {failed && <p role="alert" className="text-sm" style={{ color: 'var(--aq-error)' }}>{d.list.errorLoading}</p>}
        <EventFilters query={query} onQueryChange={setQuery} status={status} onStatusChange={setStatus} />
        <EventList events={events} query={query} status={status} reload={reload} />
      </>
    );
  }

  return (
    <main
      className="flex min-w-0 flex-1 flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--aq-bg)' }}
      data-testid="events-start"
    >
      <header
        className="flex flex-shrink-0 flex-wrap items-center justify-between gap-3 border-b px-4 py-4 sm:px-6"
        style={{ borderColor: 'var(--aq-border)' }}
      >
        <div className="min-w-0">
          <h1
            className="text-xl font-bold sm:text-[28px]"
            style={{ color: 'var(--aq-text)', fontFamily: "'Space Grotesk', sans-serif", letterSpacing: '-0.5px' }}
          >
            {d.title}
          </h1>
          <p className="text-sm" style={{ color: 'var(--aq-text2)' }}>{d.subtitle}</p>
        </div>
        {hasEvents && newEventButton}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-6">
        <div className="mx-auto flex w-full min-w-0 max-w-4xl flex-col gap-6">{body}</div>
      </div>

      {showCreate && (
        <CreateEventDialog
          onCreated={(created: AdminEvent) => router.push(`/admin/events/${created.id}`)}
          onClose={closeCreate}
        />
      )}
    </main>
  );
}
