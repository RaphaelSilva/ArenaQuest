'use client';

import type { ReactNode } from 'react';
import { Badge } from '@web/components/design-system';
import { formatEventWhen } from '@web/components/events/event-format';
import { Spinner } from '@web/components/spinner';
import { useAdminEvent } from '@web/context/admin-event-context';
import { useDict } from '@web/context/dict-context';
import { AdminEventTabs } from './AdminEventTabs';
import { EventActionsMenu } from './EventActionsMenu';
import { EventNotFound } from './EventNotFound';
import { EventPath } from './EventPath';

/**
 * The frame every tab of `/admin/events/{id}` shares: the path, the title with
 * its status, audience and date, the tab bar and the active tab's route. It
 * reads the event `AdminEventProvider` loaded and renders the tab only once
 * the event is known: a tab never sees a missing event.
 */
export function EventShell({ children }: { children: ReactNode }) {
  const dict = useDict();
  const d = dict.admin.events;
  const { event, loading, error } = useAdminEvent();

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center" role="status" aria-label={d.shell.loading}>
        <Spinner className="h-8 w-8 text-zinc-600" />
      </div>
    );
  }

  if (!event) return <EventNotFound error={error} />;

  const title = event.title || d.shell.untitled;
  const when = formatEventWhen(event, dict.events.locale);

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden" style={{ backgroundColor: 'var(--aq-bg)' }}>
      <header
        className="flex-shrink-0 border-b px-4 pt-2 sm:px-6 sm:pt-4"
        style={{ borderColor: 'var(--aq-border)' }}
      >
        <EventPath title={title} />
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 pb-2 sm:pt-2">
          <h1
            className="min-w-0 truncate text-xl font-bold sm:text-[28px]"
            style={{ color: 'var(--aq-text)', fontFamily: "'Space Grotesk', sans-serif", letterSpacing: '-0.5px' }}
          >
            {title}
          </h1>
          <Badge status={event.status} className="flex-shrink-0">
            {d.status[event.status]}
          </Badge>
          <span
            className="flex-shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-medium"
            style={{ borderColor: 'var(--aq-border2)', color: 'var(--aq-text2)' }}
            data-testid="event-audience-chip"
          >
            {d.audienceName[event.audience]}
          </span>
          <span className="text-sm" style={{ color: 'var(--aq-text2)' }} data-testid="event-shell-date">
            {when.date}
          </span>
          <EventActionsMenu event={event} />
        </div>
        <AdminEventTabs eventId={event.id} />
      </header>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto px-4 pt-4 sm:px-6 sm:pt-6">
        {children}
      </div>
    </div>
  );
}
