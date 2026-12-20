'use client';

import { useMemo } from 'react';
import { ancestorsOf } from '@web/components/admin/topics/topic-tree';
import { isArchivedTopic } from '@web/components/admin/topics/use-archive-topic';
import { useDict } from '@web/context/dict-context';
import type { TopicNode } from '@web/lib/admin-topics-api';

type LinkedTopicChipsProps = {
  /** The linked topic ids, in the order sent. */
  ids: readonly string[];
  /** Every loaded topic; an id that matches none is shown raw. */
  topics: readonly TopicNode[];
  /** Names the list for assistive technology. */
  label: string;
  /** Shown instead of the list when nothing is linked. */
  emptyText: string;
  /** `true` while a change is being saved. */
  busy?: boolean;
  onRemove: (id: string) => void;
};

/**
 * Linked topics as chips: the title, the path under it and a 44 px remove
 * control. A topic that is not published says so; an id that matches no
 * loaded topic is a chip carrying the raw id — never dropped from the list.
 */
export function LinkedTopicChips({ ids, topics, label, emptyText, busy = false, onRemove }: LinkedTopicChipsProps) {
  const dict = useDict();
  const d = dict.admin.tasks.topics;
  const t = dict.admin.topics;
  const byId = useMemo(() => new Map(topics.map((topic) => [topic.id, topic])), [topics]);

  if (ids.length === 0) {
    return (
      <p
        className="rounded-lg border border-dashed px-4 py-6 text-center text-sm"
        style={{ borderColor: 'var(--aq-border2)', color: 'var(--aq-text2)' }}
        data-testid="linked-topics-empty"
      >
        {emptyText}
      </p>
    );
  }

  const noteFor = (topic: TopicNode) =>
    isArchivedTopic(topic) ? t.detail.statusArchived : topic.status === 'draft' ? t.detail.statusDraft : '';

  return (
    <ul aria-label={label} aria-busy={busy} className="flex min-w-0 flex-wrap gap-2" data-testid="linked-topics">
      {ids.map((id) => {
        const topic = byId.get(id);
        const name = topic ? topic.title || t.untitledTopic : id;
        const path = topic ? ancestorsOf(topics, id).map((node) => node.title || t.untitledTopic) : [];
        const note = topic ? noteFor(topic) : d.unknown;
        return (
          <li
            key={id}
            data-linked-topic-id={id}
            className="flex min-h-11 min-w-0 max-w-full items-center gap-1 rounded-lg border pl-3 text-sm"
            style={{ borderColor: 'var(--aq-border2)', background: 'var(--aq-bg2)', color: 'var(--aq-text)' }}
          >
            <span className="min-w-0 py-1">
              <span className="block break-words">
                <span className={topic ? 'font-semibold' : 'break-all font-mono text-xs'}>{name}</span>
                {note && (
                  <span className="ml-2 text-xs" style={{ color: 'var(--aq-text3)' }}>
                    ({note})
                  </span>
                )}
              </span>
              {topic && (
                <span className="block break-words text-xs" style={{ color: 'var(--aq-text3)' }} data-testid="linked-topic-path">
                  {path.length > 0 ? path.join(' / ') : t.picker.rootPath}
                </span>
              )}
            </span>
            <button
              type="button"
              aria-label={d.remove(name)}
              onClick={() => onRemove(id)}
              className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg transition-colors duration-150 hover:bg-[var(--aq-bg3)] focus:outline-none focus:ring-2 focus:ring-[var(--aq-accent)]"
              style={{ color: 'var(--aq-text2)' }}
            >
              <svg aria-hidden="true" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
