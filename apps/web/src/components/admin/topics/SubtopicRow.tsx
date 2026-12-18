'use client';

import Link from 'next/link';
import { ActionMenu, type ActionMenuItem } from '@web/components/admin/ActionMenu';
import { Badge } from '@web/components/design-system';
import { useDict } from '@web/context/dict-context';
import type { TopicNode } from '@web/lib/admin-topics-api';
import { adminTopicHref } from './AdminTopicTabs';
import { STATUS_BADGE_MAP } from './topic-status-badge';
import { isArchivedTopic } from './use-archive-topic';

export type SubtopicRowProps = {
  topic: TopicNode;
  /** 1-based place in the list, as shown. */
  position: number;
  /** How many direct children the topic has. The list endpoint has no media count (RFC 0029, R6). */
  subtopicCount: number;
  /** The row menu's entries; an empty list shows no menu. */
  actions: readonly ActionMenuItem[];
};

/**
 * One topic of a list: its position, its title — the link that opens it — the
 * number of subtopics, the status, *Abrir* and a menu. A single click or tap
 * does everything; an archived topic is dimmed and still opens.
 * M33 Task 05 adds the reorder controls here, before the position.
 */
export function SubtopicRow({ topic, position, subtopicCount, actions }: SubtopicRowProps) {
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
      className="flex min-w-0 items-center gap-2 border-b py-1 sm:gap-3"
      style={{ borderColor: 'var(--aq-border)' }}
      data-testid="subtopic-row"
    >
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
