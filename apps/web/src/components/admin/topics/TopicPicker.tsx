'use client';

import Link from 'next/link';
import { useId, useMemo, useState, type KeyboardEvent, type Ref } from 'react';
import { Badge } from '@web/components/design-system';
import { useDict } from '@web/context/dict-context';
import type { TopicNode } from '@web/lib/admin-topics-api';
import { searchTopics } from './topic-search';
import { STATUS_BADGE_MAP } from './topic-status-badge';
import { isArchivedTopic } from './use-archive-topic';

export type TopicPickerProps = {
  /** The topics already loaded (`GET /admin/topics`); the search never requests anything. */
  topics: readonly TopicNode[];
  /** The visible label of the search field. */
  label: string;
  /** Ids never offered — the topic itself, the ones already chosen. */
  exclude?: Iterable<string>;
  /**
   * Renders each result as a link to this address. Use it to navigate: a real
   * link goes through the unsaved-changes guard like any other.
   */
  hrefFor?: (topic: TopicNode) => string;
  /** Called with the chosen topic — on its own (results are buttons) or after a link was followed. */
  onPick?: (topic: TopicNode) => void;
  /** The search field, for a dialog that focuses it on open. */
  inputRef?: Ref<HTMLInputElement>;
  /** Lists nothing until something is typed — for a page that already shows its topics. */
  searchOnly?: boolean;
  /** Classes of the result list — a dialog caps its height, a page lets it grow. */
  listClassName?: string;
};

const OPTION_CLASS =
  'flex min-h-11 w-full min-w-0 items-center gap-3 px-3 py-2 text-left text-sm transition-colors duration-150 hover:bg-[var(--aq-bg3)]';

/**
 * Finds a topic by name: a search field over the loaded list and the matches,
 * each with its status and its path. It matches a title or a tag name,
 * ignoring case and accents (`searchTopics`). Focus stays in the field: the
 * arrow keys move through the results and Enter chooses the
 * active one. Every result is at least 44 px tall. It works inline on a page
 * and inside `TopicPickerDialog`.
 */
export function TopicPicker({ topics, label, exclude, hrefFor, onPick, inputRef, searchOnly = false, listClassName = '' }: TopicPickerProps) {
  const dict = useDict();
  const d = dict.admin.topics;
  const p = d.picker;
  const ids = { search: useId(), list: useId(), option: useId() };
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const idle = searchOnly && query.trim() === '';
  const results = useMemo(
    () => (idle ? [] : searchTopics(topics, query, { exclude })),
    [idle, topics, query, exclude],
  );
  const active = Math.min(activeIndex, results.length - 1);
  const optionId = (index: number) => `${ids.option}-${index}`;

  const statusLabel = (topic: TopicNode) =>
    isArchivedTopic(topic)
      ? d.detail.statusArchived
      : topic.status === 'published'
        ? d.detail.statusPublished
        : d.detail.statusDraft;

  function moveTo(index: number) {
    const next = Math.max(0, Math.min(index, results.length - 1));
    setActiveIndex(next);
    document.getElementById(optionId(next))?.scrollIntoView?.({ block: 'nearest' });
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      // Never the implicit submit of a form the picker happens to sit in.
      event.preventDefault();
      if (active >= 0) document.getElementById(optionId(active))?.click();
      return;
    }
    if (results.length === 0) return;
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    moveTo(event.key === 'ArrowDown' ? active + 1 : active - 1);
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <label htmlFor={ids.search} className="mb-1 block text-sm font-medium" style={{ color: 'var(--aq-text2)' }}>
        {label}
      </label>
      <input
        id={ids.search}
        ref={inputRef}
        type="search"
        role="combobox"
        aria-expanded={results.length > 0}
        aria-controls={ids.list}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? optionId(active) : undefined}
        autoComplete="off"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActiveIndex(0);
        }}
        onKeyDown={onKeyDown}
        placeholder={p.searchPlaceholder}
        className="min-h-11 w-full rounded-lg border bg-transparent px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--aq-accent)]"
        style={{ borderColor: 'var(--aq-border2)', color: 'var(--aq-text)' }}
      />

      <p role="status" className="sr-only">
        {idle ? '' : results.length === 0 ? p.noMatches : p.resultCount(results.length)}
      </p>

      {results.length === 0 && !idle && (
        <p className="py-4 text-sm" style={{ color: 'var(--aq-text2)' }} data-testid="topic-picker-empty">
          {p.noMatches}
        </p>
      )}
      <ul
        id={ids.list}
        role="listbox"
        aria-label={p.resultsLabel}
        hidden={results.length === 0}
        className={`mt-3 min-h-0 overflow-y-auto rounded-lg border ${listClassName}`}
        style={{ borderColor: 'var(--aq-border2)' }}
        data-testid="topic-picker-results"
      >
        {results.map(({ topic, path }, index) => {
          const selected = index === active;
          const archived = isArchivedTopic(topic);
          const shared = {
            id: optionId(index),
            role: 'option',
            'aria-selected': selected,
            // Focus stays in the search field; the pointer and Enter choose.
            tabIndex: -1,
            onMouseMove: () => setActiveIndex(index),
            className: OPTION_CLASS,
            style: { color: 'var(--aq-text)', background: selected ? 'var(--aq-bg3)' : undefined },
          } as const;
          const body = (
            <>
              <span className="min-w-0 flex-1">
                <span className={`block break-words font-medium ${archived ? 'opacity-60' : ''}`}>
                  {topic.title || d.untitledTopic}
                </span>
                <span className="block break-words text-xs" style={{ color: 'var(--aq-text3)' }}>
                  {path.length > 0 ? path.map((title) => title || d.untitledTopic).join(' / ') : p.rootPath}
                </span>
              </span>
              <Badge status={STATUS_BADGE_MAP[archived ? 'archived' : topic.status] || 'draft'} size="sm" className="flex-shrink-0">
                {statusLabel(topic)}
              </Badge>
            </>
          );
          return (
            <li key={topic.id} role="presentation" className="border-b last:border-b-0" style={{ borderColor: 'var(--aq-border)' }}>
              {hrefFor ? (
                <Link {...shared} href={hrefFor(topic)} onClick={() => onPick?.(topic)}>
                  {body}
                </Link>
              ) : (
                <button {...shared} type="button" onClick={() => onPick?.(topic)}>
                  {body}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
