'use client';

import Link from 'next/link';
import { useDict } from '@web/context/dict-context';
import type { TopicNode } from '@web/lib/admin-topics-api';
import { adminTopicHref } from './AdminTopicTabs';

type TopicSiblingListProps = {
  /** The current topic's id. */
  topicId: string;
  /** The current topic's parent, or `null` for a root. */
  parent: Pick<TopicNode, 'id' | 'title'> | null;
  /** The parent's children in order — the roots for a root — the current topic included. */
  siblings: readonly Pick<TopicNode, 'id' | 'title' | 'archived' | 'status'>[];
};

/**
 * *Em {pai}*: the topic's siblings in order, the current one marked, and a
 * link up to the parent. For a root it lists the roots and has no link up.
 * It replaces glancing at the tree, so it is shown beside the tab on a desktop.
 */
export function TopicSiblingList({ topicId, parent, siblings }: TopicSiblingListProps) {
  const dict = useDict();
  const d = dict.admin.topics.shell;
  const untitled = dict.admin.topics.untitledTopic;
  const heading = parent ? d.siblingsIn(parent.title || untitled) : d.siblingsRoots;

  return (
    <nav aria-label={heading} data-testid="topic-sibling-list">
      <h2
        className="mb-2 truncate text-xs font-semibold uppercase tracking-wide"
        style={{ color: 'var(--aq-text3)' }}
      >
        {heading}
      </h2>
      {parent && (
        <Link
          href={adminTopicHref(parent.id)}
          className="mb-2 flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-sm transition-colors duration-150 hover:bg-[var(--aq-bg2)] hover:text-[var(--aq-text)]"
          style={{ color: 'var(--aq-text2)' }}
        >
          <span aria-hidden="true">↑</span>
          <span className="truncate">{d.upTo(parent.title || untitled)}</span>
        </Link>
      )}
      <ul className="space-y-0.5">
        {siblings.map((sibling) => {
          const current = sibling.id === topicId;
          const dimmed = sibling.archived || sibling.status === 'archived';
          return (
            <li key={sibling.id}>
              <Link
                href={adminTopicHref(sibling.id)}
                aria-current={current ? 'page' : undefined}
                className={`flex min-h-9 items-center rounded-lg border-l-2 px-2 text-sm transition-colors duration-150 hover:bg-[var(--aq-bg2)] ${dimmed ? 'opacity-50' : ''}`}
                style={{
                  borderColor: current ? 'var(--aq-accent)' : 'transparent',
                  color: current ? 'var(--aq-accent)' : 'var(--aq-text)',
                  fontWeight: current ? 600 : 400,
                }}
              >
                <span className="truncate">{sibling.title || untitled}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
