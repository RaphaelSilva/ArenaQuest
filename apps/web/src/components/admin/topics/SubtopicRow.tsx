'use client';

import Link from 'next/link';
import { ActionMenu, type ActionMenuItem } from '@web/components/admin/ActionMenu';
import { Badge } from '@web/components/design-system';
import { useDict } from '@web/context/dict-context';
import type { TopicNode } from '@web/lib/admin-topics-api';
import { adminTopicHref } from './AdminTopicTabs';
import { STATUS_BADGE_MAP } from './topic-status-badge';
import { isArchivedTopic } from './use-archive-topic';
import type { RowDrag } from './use-sibling-reorder';

export type SubtopicRowProps = {
  topic: TopicNode;
  /** 1-based place in the list, as shown. */
  position: number;
  /** How many direct children the topic has. The list endpoint has no media count (RFC 0029, R6). */
  subtopicCount: number;
  /** The row menu's entries; an empty list shows no menu. */
  actions: readonly ActionMenuItem[];
  /** The drag wiring; without it the row has no handle and takes no drop. */
  drag?: RowDrag;
};

/**
 * One topic of a list: its position, its title — the link that opens it — the
 * number of subtopics, the status, *Abrir* and a menu. A single click or tap
 * does everything; an archived topic is dimmed and still opens. With `drag`,
 * a handle before the position drags the row (from 640 px — a touch screen
 * and the keyboard reorder from the menu) and an accent line shows where a
 * dragged sibling would land.
 */
export function SubtopicRow({ topic, position, subtopicCount, actions, drag }: SubtopicRowProps) {
  const dict = useDict();
  const d = dict.admin.topics;
  const title = topic.title || d.untitledTopic;
  const href = adminTopicHref(topic.id);
  const statusLabel = {
    draft: d.detail.statusDraft,
    published: d.detail.statusPublished,
    archived: d.detail.statusArchived,
  }[topic.status];

  return (
    <li
      className={`flex min-w-0 items-center gap-2 border-b py-1 sm:gap-3 ${drag?.dragging ? 'opacity-50' : ''}`}
      style={{
        borderColor: 'var(--aq-border)',
        boxShadow: drag?.dropEdge
          ? `inset 0 ${drag.dropEdge === 'before' ? '2px' : '-2px'} 0 var(--aq-accent)`
          : undefined,
      }}
      data-testid="subtopic-row"
      data-topic-row={topic.id}
      data-drop-edge={drag?.dropEdge ?? undefined}
      onDragOver={drag?.onDragOver}
      onDragLeave={drag?.onDragLeave}
      onDrop={drag?.onDrop}
    >
      {drag && (
        <span
          draggable
          aria-hidden="true"
          title={d.move.dragHint}
          data-testid="subtopic-drag-handle"
          onDragStart={(event) => {
            const row = event.currentTarget.closest('li');
            if (row && event.dataTransfer?.setDragImage) event.dataTransfer.setDragImage(row, 0, 0);
            drag.onDragStart(event);
          }}
          onDragEnd={drag.onDragEnd}
          className="hidden h-11 w-5 flex-shrink-0 cursor-grab items-center justify-center active:cursor-grabbing sm:flex"
          style={{ color: 'var(--aq-text3)' }}
        >
          <svg viewBox="0 0 12 20" className="h-4 w-3" fill="currentColor">
            <circle cx="3" cy="4" r="1.5" />
            <circle cx="9" cy="4" r="1.5" />
            <circle cx="3" cy="10" r="1.5" />
            <circle cx="9" cy="10" r="1.5" />
            <circle cx="3" cy="16" r="1.5" />
            <circle cx="9" cy="16" r="1.5" />
          </svg>
        </span>
      )}
      <div className={`flex min-w-0 flex-1 items-center gap-2 sm:gap-3 ${isArchivedTopic(topic) ? 'opacity-50' : ''}`}>
        <span
          aria-label={d.subtopics.position(position)}
          className="w-6 flex-shrink-0 text-right font-mono text-xs tabular-nums"
          style={{ color: 'var(--aq-text3)' }}
        >
          {position}
        </span>
        <div className="min-w-0 flex-1">
          <Link
            href={href}
            className="flex min-h-11 flex-col justify-center rounded-md hover:text-[var(--aq-accent)]"
            style={{ color: 'var(--aq-text)' }}
          >
            <span className="truncate text-sm font-semibold">{title}</span>
            <span className="truncate text-xs font-normal" style={{ color: 'var(--aq-text3)' }}>
              {d.subtopics.count(subtopicCount)}
            </span>
          </Link>
        </div>
        <Badge status={STATUS_BADGE_MAP[topic.status] || 'draft'} className="flex-shrink-0">
          {statusLabel}
        </Badge>
      </div>
      {/* The title already opens the topic; *Abrir* is the explicit control where there is room. */}
      <Link
        href={href}
        aria-label={d.openTopicPageLabel(title)}
        className="hidden min-h-11 flex-shrink-0 items-center rounded-md px-2 text-sm font-semibold hover:underline sm:flex"
        style={{ color: 'var(--aq-accent)' }}
      >
        {d.openTopicPage}
      </Link>
      {actions.length > 0 && <ActionMenu label={d.actions.rowMenuLabel(title)} items={actions} />}
    </li>
  );
}
