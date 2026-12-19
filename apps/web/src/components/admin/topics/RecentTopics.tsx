'use client';

import Link from 'next/link';
import { Badge } from '@web/components/design-system';
import { useDict } from '@web/context/dict-context';
import type { TopicNode } from '@web/lib/admin-topics-api';
import { adminTopicHref } from './AdminTopicTabs';
import { useRecentTopicIds } from './recent-topics';
import { STATUS_BADGE_MAP } from './topic-status-badge';
import { ancestorsOf } from './topic-tree';
import { isArchivedTopic } from './use-archive-topic';

type RecentTopicsProps = {
  /** The loaded list; a remembered id that is not in it is not shown. */
  nodes: readonly TopicNode[];
};

/**
 * *Continuar editando*: the topics last opened on this device, most recent
 * first, each with its path and status. The device remembers ids only, so the
 * titles are always the loaded ones. With nothing to show — no id remembered,
 * none still in the list, or storage unavailable — the section is absent.
 */
export function RecentTopics({ nodes }: RecentTopicsProps) {
  const dict = useDict();
  const d = dict.admin.topics;
  const ids = useRecentTopicIds();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const recent = ids.map((id) => byId.get(id)).filter((t): t is TopicNode => t !== undefined);

  if (recent.length === 0) return null;

  return (
    <section aria-labelledby="topics-recent-heading" data-testid="recent-topics">
      <h2 id="topics-recent-heading" className="mb-2 text-sm font-semibold" style={{ color: 'var(--aq-text)' }}>
        {d.start.recentHeading}
      </h2>
      <ul
        aria-labelledby="topics-recent-heading"
        className="grid grid-cols-1 gap-2 sm:grid-cols-2"
      >
        {recent.map((topic) => {
          const archived = isArchivedTopic(topic);
          const path = ancestorsOf(nodes, topic.id).map((a) => a.title || d.untitledTopic);
          const statusLabel = archived
            ? d.detail.statusArchived
            : topic.status === 'published'
              ? d.detail.statusPublished
              : d.detail.statusDraft;
          return (
            <li key={topic.id} className="min-w-0">
              <Link
                href={adminTopicHref(topic.id)}
                className="flex min-h-11 min-w-0 items-center gap-3 rounded-lg border px-3 py-2 transition-colors duration-150 hover:bg-[var(--aq-bg2)]"
                style={{ borderColor: 'var(--aq-border)', color: 'var(--aq-text)' }}
              >
                <span className={`min-w-0 flex-1 ${archived ? 'opacity-50' : ''}`}>
                  <span className="block truncate text-sm font-semibold">{topic.title || d.untitledTopic}</span>
                  <span className="block truncate text-xs" style={{ color: 'var(--aq-text3)' }}>
                    {path.length > 0 ? path.join(' / ') : d.picker.rootPath}
                  </span>
                </span>
                <Badge status={STATUS_BADGE_MAP[archived ? 'archived' : topic.status] || 'draft'} size="sm" className="flex-shrink-0">
                  {statusLabel}
                </Badge>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
