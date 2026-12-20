'use client';

import { useState } from 'react';
import type { ActionMenuItem } from '@web/components/admin/ActionMenu';
import { ConfirmDialog } from '@web/components/admin/shared/ConfirmDialog';
import { ShowArchivedToggle } from '@web/components/admin/shared/ShowArchivedToggle';
import { Toast, useToast } from '@web/components/admin/shared/Toast';
import { useShowArchived } from '@web/components/admin/shared/use-show-archived';
import { normalizeSearch } from '@web/components/admin/topics/topic-search';
import { useDict } from '@web/context/dict-context';
import type { AdminEvent } from '@web/lib/admin-events-api';
import type { EventStatusFilter } from './EventFilters';
import { EventRow } from './EventRow';
import { RenameEventDialog } from './RenameEventDialog';
import { useArchiveEvent } from './use-archive-event';

type EventListProps = {
  /** Every event `GET /admin/events` returned, in the API's order. */
  events: readonly AdminEvent[];
  query: string;
  status: EventStatusFilter;
  /** Re-reads the list after a write. */
  reload: () => Promise<void>;
};

/**
 * The events of the start screen, narrowed by the search (title, location and
 * slug; case- and accent-insensitive) and the status filter: the live ones in
 * the API's order, then the archived ones dimmed in their own group, which the
 * shared toggle hides unless the filter asks for archived events. Each row's
 * menu renames, archives (after asking) and copies the id — never publishes.
 */
export function EventList({ events, query, status, reload }: EventListProps) {
  const dict = useDict();
  const d = dict.admin.events;
  const { toast, showToast } = useToast();
  const archive = useArchiveEvent(showToast, () => void reload());
  const [renaming, setRenaming] = useState<AdminEvent | null>(null);
  const [showArchived] = useShowArchived();

  const needle = normalizeSearch(query);
  const matches = events.filter(
    (event) =>
      (status === 'all' || event.status === status) &&
      (!needle || [event.title, event.location, event.slug].some((text) => normalizeSearch(text).includes(needle))),
  );
  const live = matches.filter((event) => event.status !== 'archived');
  const archived = matches.filter((event) => event.status === 'archived');
  // The toggle belongs to the unfiltered view: a status filter already says what is listed.
  const toggleApplies = status === 'all';
  const archivedListed = !toggleApplies || showArchived;
  const hasArchived = events.some((event) => event.status === 'archived');

  async function copyId(event: AdminEvent) {
    try {
      await navigator.clipboard.writeText(event.id);
      showToast(d.settings.idCopied, 'success');
    } catch {
      showToast(d.settings.idCopyFailed, 'error');
    }
  }

  function rowActions(event: AdminEvent): ActionMenuItem[] {
    return [
      { key: 'rename', label: d.actions.rename, onSelect: () => setRenaming(event) },
      ...(event.status === 'archived'
        ? []
        : [{ key: 'archive', label: d.actions.archive, danger: true, onSelect: () => archive.request(event) }]),
      { key: 'copy-id', label: d.actions.copyId, onSelect: () => void copyId(event) },
    ];
  }

  const rows = (list: readonly AdminEvent[], label: string) => (
    <ul aria-label={label} className="min-w-0 border-t" style={{ borderColor: 'var(--aq-border)' }}>
      {list.map((event) => (
        <EventRow key={event.id} event={event} actions={rowActions(event)} />
      ))}
    </ul>
  );

  const nothingListed = live.length === 0 && (archived.length === 0 || !archivedListed);

  return (
    <section className="flex min-w-0 flex-col gap-2" data-testid="events-start-list">
      <p className="text-xs" style={{ color: 'var(--aq-text3)' }} data-testid="events-start-count">
        {d.start.countLabel(live.length + (archivedListed ? archived.length : 0))}
      </p>
      {live.length > 0 && rows(live, d.start.listLabel)}
      {nothingListed && (
        <div className="py-8 text-center" data-testid="events-start-no-match">
          <p className="text-sm font-medium" style={{ color: 'var(--aq-text)' }}>{d.list.emptyFilteredTitle}</p>
          <p className="text-sm" style={{ color: 'var(--aq-text2)' }}>{d.start.noMatch}</p>
        </div>
      )}
      {toggleApplies && hasArchived && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 pt-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--aq-text3)' }}>
            {d.start.archivedHeading}
          </h2>
          <ShowArchivedToggle label={d.start.showArchived} />
        </div>
      )}
      {archivedListed && archived.length > 0 && (
        <div data-testid="events-start-archived">{rows(archived, d.start.archivedHeading)}</div>
      )}

      {renaming && (
        <RenameEventDialog
          event={renaming}
          onClose={() => setRenaming(null)}
          showToast={showToast}
          onRenamed={() => void reload()}
        />
      )}
      {archive.target && (
        <ConfirmDialog message={archive.message} onConfirm={archive.confirm} onCancel={archive.cancel} />
      )}
      {toast && <Toast toast={toast} />}
    </section>
  );
}
