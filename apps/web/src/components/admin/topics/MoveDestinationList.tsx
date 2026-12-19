'use client';

import { useId, useMemo, useState } from 'react';
import { useDict } from '@web/context/dict-context';
import type { MoveTarget } from './topic-tree';

export type MoveDestinationListProps = {
  /** Every live topic, in tree order. */
  targets: readonly MoveTarget[];
  /** The chosen destination; `null` is the root. */
  value: string | null;
  onChange: (destinationId: string | null) => void;
  /** The moved topic. Listed, never selectable. */
  topicId: string;
  /** Its descendants. Listed, never selectable — choosing one would be a cycle. */
  descendantIds: ReadonlySet<string>;
  /** The parent the topic hangs from today; `null` when it is a root. */
  currentParentId: string | null;
  disabled?: boolean;
};

/** Case- and accent-insensitive, so "chudan" finds "Chūdan". */
const fold = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** The indent stops growing at this depth, so a deep tree never scrolls sideways on a phone. */
const MAX_INDENT = 6;

/**
 * Step one of *Mover para…*: a search field and the destinations as an
 * indented radio list — the root first, then every live topic. The topic
 * itself and its descendants are shown disabled, and the current parent is
 * labelled. Every row is at least 44 px tall.
 */
export function MoveDestinationList({
  targets,
  value,
  onChange,
  topicId,
  descendantIds,
  currentParentId,
  disabled = false,
}: MoveDestinationListProps) {
  const dict = useDict();
  const d = dict.admin.topics;
  const m = d.move;
  const ids = { search: useId(), group: useId() };
  const [query, setQuery] = useState('');

  const needle = fold(query.trim());
  const shown = useMemo(
    () => (needle ? targets.filter((target) => fold(target.title).includes(needle)) : targets),
    [targets, needle],
  );
  const showRoot = !needle || fold(m.root).includes(needle);

  const option = (key: string, id: string | null, title: string, depth: number, blocked: boolean, note: string | null) => (
    <li key={key} className="border-b last:border-b-0" style={{ borderColor: 'var(--aq-border)' }}>
      <label
        className={`flex min-h-11 items-center gap-3 px-3 py-2 text-sm ${
          blocked ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:bg-[var(--aq-bg3)]'
        }`}
        style={{ color: 'var(--aq-text)', paddingLeft: `calc(0.75rem + ${Math.min(depth, MAX_INDENT)} * 1rem)` }}
      >
        <input
          type="radio"
          name={ids.group}
          value={id ?? ''}
          checked={value === id}
          disabled={blocked || disabled}
          onChange={() => onChange(id)}
          className="h-4 w-4 flex-shrink-0"
          style={{ accentColor: 'var(--aq-accent)' }}
        />
        <span className="min-w-0 flex-1 break-words">
          {title}
          {note && (
            <span className="ml-2 text-xs" style={{ color: 'var(--aq-text3)' }}>
              ({note})
            </span>
          )}
        </span>
      </label>
    </li>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <label htmlFor={ids.search} className="mb-1 block text-sm font-medium" style={{ color: 'var(--aq-text2)' }}>
        {m.searchLabel}
      </label>
      <input
        id={ids.search}
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={m.searchPlaceholder}
        className="min-h-11 w-full rounded-lg border bg-transparent px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--aq-accent)]"
        style={{ borderColor: 'var(--aq-border2)', color: 'var(--aq-text)' }}
      />

      <fieldset className="mt-4 flex min-h-0 flex-1 flex-col">
        <legend className="mb-1 text-sm font-medium" style={{ color: 'var(--aq-text2)' }}>
          {m.destinationLegend}
        </legend>
        {!showRoot && shown.length === 0 ? (
          <p className="py-4 text-sm" style={{ color: 'var(--aq-text2)' }}>
            {m.noMatches}
          </p>
        ) : (
          <ul
            className="min-h-0 flex-1 overflow-y-auto rounded-lg border sm:max-h-[40dvh]"
            style={{ borderColor: 'var(--aq-border2)' }}
            data-testid="move-destinations"
          >
            {showRoot && option('root', null, m.root, 0, disabled, currentParentId === null ? m.currentParent : null)}
            {shown.map((target) => {
              const isSelf = target.id === topicId;
              const blocked = isSelf || descendantIds.has(target.id);
              const note = isSelf
                ? m.self
                : blocked
                  ? m.descendant
                  : target.id === currentParentId
                    ? m.currentParent
                    : null;
              return option(target.id, target.id, target.title || d.untitledTopic, target.depth, blocked, note);
            })}
          </ul>
        )}
      </fieldset>
    </div>
  );
}
