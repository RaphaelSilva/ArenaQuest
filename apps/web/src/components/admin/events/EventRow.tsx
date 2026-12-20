'use client';

import Link from 'next/link';
import { ActionMenu, type ActionMenuItem } from '@web/components/admin/ActionMenu';
import { Badge } from '@web/components/design-system';
import { formatEventWhen } from '@web/components/events/event-format';
import { useDict } from '@web/context/dict-context';
import type { AdminEvent } from '@web/lib/admin-events-api';
import { isEventDone } from './event-past';

export type EventRowProps = {
  event: AdminEvent;
  /** The row menu's entries. */
  actions: readonly ActionMenuItem[];
};

/**
 * One event of the start screen: its title — the link that opens it — the date
 * in the event's own zone, the location when there is one, *Realizado* once it
 * is over, the status and a menu. An archived event is dimmed and still opens.
 */
export function EventRow({ event, actions }: EventRowProps) {
  const dict = useDict();
  const d = dict.admin.events;
  const title = event.title || d.shell.untitled;
  const when = formatEventWhen(event, dict.events.locale);
  const href = `/admin/events/${event.id}`;

  return (
    <li
      className="flex min-w-0 items-center gap-2 border-b py-1 sm:gap-3"
      style={{ borderColor: 'var(--aq-border)' }}
      data-testid="event-row"
      data-event-row={event.id}
    >
      <div className={`flex min-w-0 flex-1 items-center gap-2 sm:gap-3 ${event.status === 'archived' ? 'opacity-50' : ''}`}>
        <Link
          href={href}
          className="flex min-h-11 min-w-0 flex-1 flex-col justify-center rounded-md hover:text-[var(--aq-accent)]"
          style={{ color: 'var(--aq-text)' }}
        >
          <span className="truncate text-sm font-semibold">{title}</span>
          <span className="truncate text-xs font-normal" style={{ color: 'var(--aq-text3)' }}>
            {dict.events.when(when.date, when.time, when.zone)}
            {event.location ? ` · ${event.location}` : ''}
          </span>
        </Link>
        {isEventDone(event) && (
          <span className="flex-shrink-0 text-xs font-medium" style={{ color: 'var(--aq-text3)' }}>
            {d.start.done}
          </span>
        )}
        <Badge status={event.status} className="flex-shrink-0">
          {d.status[event.status]}
        </Badge>
      </div>
      <ActionMenu label={d.start.rowMenuLabel(title)} items={actions} />
    </li>
  );
}
