'use client';

import type { ReactNode } from 'react';
import { Badge } from '@web/components/design-system';
import { Spinner } from '@web/components/spinner';
import { useAdminTopics } from '@web/context/admin-topic-context';
import { useDict } from '@web/context/dict-context';
import { AdminTopicTabs } from './AdminTopicTabs';
import { TopicActionsMenu } from './TopicActionsMenu';
import { TopicNotFound } from './TopicNotFound';
import { TopicPath } from './TopicPath';
import { TopicSiblingList } from './TopicSiblingList';
import { TopicSwitcher } from './TopicSwitcher';
import { STATUS_BADGE_MAP } from './topic-status-badge';

/**
 * The frame every tab of `/admin/topics/{id}` shares: the path, the title
 * with its status, *Trocar de tópico* and the actions menu, the tab bar, the active tab's route and — from `xl`, beside
 * it — the sibling list. It reads the one list `AdminTopicProvider` loaded,
 * and renders the tab only once the topic is known: a tab never sees a
 * missing topic.
 */
export function TopicShell({ children }: { children: ReactNode }) {
  const dict = useDict();
  const d = dict.admin.topics;
  const { topic, ancestors, siblings, loading, error } = useAdminTopics();

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center" role="status" aria-label={d.shell.loading}>
        <Spinner className="h-8 w-8 text-zinc-600" />
      </div>
    );
  }

  if (!topic) return <TopicNotFound error={error} />;

  const parent = ancestors.length > 0 ? ancestors[ancestors.length - 1] : null;
  const statusLabel = {
    draft: d.detail.statusDraft,
    published: d.detail.statusPublished,
    archived: d.detail.statusArchived,
  }[topic.status];

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden" style={{ backgroundColor: 'var(--aq-bg)' }}>
      <header
        className="flex-shrink-0 border-b px-4 pt-2 sm:px-6 sm:pt-4"
        style={{ borderColor: 'var(--aq-border)' }}
      >
        <TopicPath ancestors={ancestors} title={topic.title} />
        <div className="flex min-w-0 items-center gap-3 pb-2 sm:pt-2">
          <h1
            className="min-w-0 truncate text-xl font-bold sm:text-[28px]"
            style={{ color: 'var(--aq-text)', fontFamily: "'Space Grotesk', sans-serif", letterSpacing: '-0.5px' }}
          >
            {topic.title || d.untitledTopic}
          </h1>
          <Badge status={STATUS_BADGE_MAP[topic.status] || 'draft'} className="flex-shrink-0">
            {statusLabel}
          </Badge>
          <div className="ml-auto flex flex-shrink-0 items-center gap-2">
            <TopicSwitcher topicId={topic.id} />
            <TopicActionsMenu topic={topic} />
          </div>
        </div>
        <AdminTopicTabs topicId={topic.id} />
      </header>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-w-0 flex-1 flex-col overflow-y-auto px-4 pt-4 sm:px-6 sm:pt-6">
          {children}
        </div>
        <aside
          className="hidden w-64 flex-shrink-0 overflow-y-auto border-l p-4 xl:block"
          style={{ borderColor: 'var(--aq-border)' }}
        >
          <TopicSiblingList topicId={topic.id} parent={parent} siblings={siblings} />
        </aside>
      </div>
    </div>
  );
}
