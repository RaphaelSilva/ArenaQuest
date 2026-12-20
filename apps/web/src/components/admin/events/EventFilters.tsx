'use client';

import { useDict } from '@web/context/dict-context';
import type { AdminEventStatus } from '@web/lib/admin-events-api';

export type EventStatusFilter = 'all' | AdminEventStatus;

const FILTERS: readonly EventStatusFilter[] = ['all', 'draft', 'published', 'archived'];

type EventFiltersProps = {
  query: string;
  onQueryChange: (query: string) => void;
  status: EventStatusFilter;
  onStatusChange: (status: EventStatusFilter) => void;
};

/** The start screen's search field and status filter; both narrow the loaded list and send no request. */
export function EventFilters({ query, onQueryChange, status, onStatusChange }: EventFiltersProps) {
  const dict = useDict();
  const d = dict.admin.events;

  return (
    <section className="flex min-w-0 flex-col gap-3" data-testid="events-start-filters">
      <div>
        <label htmlFor="evs-search" className="mb-1 block text-sm font-medium" style={{ color: 'var(--aq-text2)' }}>
          {d.start.searchLabel}
        </label>
        <input
          id="evs-search"
          type="search"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder={d.start.searchPlaceholder}
          autoComplete="off"
          className="min-h-11 w-full rounded border border-zinc-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-50"
        />
      </div>
      <div role="group" aria-label={d.start.filterLabel} className="flex flex-wrap gap-2">
        {FILTERS.map((filter) => {
          const active = filter === status;
          return (
            <button
              key={filter}
              type="button"
              aria-pressed={active}
              onClick={() => onStatusChange(filter)}
              className="min-h-11 min-w-11 rounded-full border px-4 text-sm font-medium transition-colors duration-150"
              style={{
                borderColor: active ? 'var(--aq-accent)' : 'var(--aq-border2)',
                background: active ? 'var(--aq-accent-glow)' : 'transparent',
                color: active ? 'var(--aq-accent)' : 'var(--aq-text2)',
              }}
            >
              {filter === 'all' ? d.start.filterAll : d.status[filter]}
            </button>
          );
        })}
      </div>
    </section>
  );
}
