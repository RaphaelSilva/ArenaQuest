'use client';

import Link from 'next/link';
import { useDict } from '@web/context/dict-context';
import type { TopicNode } from '@web/lib/admin-topics-api';
import { adminTopicHref } from './AdminTopicTabs';

type TopicPathProps = {
  /** Root → parent of the current topic. */
  ancestors: readonly Pick<TopicNode, 'id' | 'title'>[];
  /** The current topic's title, shown as the last, unlinked segment. */
  title: string;
};

const LINK_CLASS = 'transition-colors duration-150 hover:text-[var(--aq-text)]';

/**
 * The way to the topic: `Tópicos / Programa / 9º Kyu`, a link per segment.
 * Under 640 px it collapses to one back link — to the parent, or to the start
 * screen for a root.
 */
export function TopicPath({ ancestors, title }: TopicPathProps) {
  const dict = useDict();
  const d = dict.admin.topics.shell;
  const untitled = dict.admin.topics.untitledTopic;
  const parent = ancestors.length > 0 ? ancestors[ancestors.length - 1] : null;

  return (
    <nav aria-label={d.pathLabel} className="text-sm" style={{ color: 'var(--aq-text2)' }}>
      {/* Phone: one back link, 44 px tall */}
      <Link
        href={adminTopicHref(parent?.id ?? null)}
        className={`-ml-1 flex min-h-11 min-w-0 items-center gap-1.5 sm:hidden ${LINK_CLASS}`}
        data-testid="topic-path-back"
      >
        <svg aria-hidden="true" className="h-4 w-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
        </svg>
        <span className="truncate">{d.backTo(parent ? parent.title || untitled : d.pathRoot)}</span>
      </Link>

      {/* From 640 px: every segment */}
      <ol className="hidden min-w-0 flex-wrap items-center gap-x-2 gap-y-1 sm:flex" data-testid="topic-path-segments">
        <li>
          <Link href={adminTopicHref(null)} className={LINK_CLASS}>{d.pathRoot}</Link>
        </li>
        {ancestors.map((ancestor) => (
          <li key={ancestor.id} className="flex min-w-0 items-center gap-2">
            <span aria-hidden="true">/</span>
            <Link href={adminTopicHref(ancestor.id)} className={`truncate ${LINK_CLASS}`}>
              {ancestor.title || untitled}
            </Link>
          </li>
        ))}
        <li className="flex min-w-0 items-center gap-2">
          <span aria-hidden="true">/</span>
          <span aria-current="page" className="truncate font-medium" style={{ color: 'var(--aq-text)' }}>
            {title || untitled}
          </span>
        </li>
      </ol>
    </nav>
  );
}
