'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@web/components/design-system';
import { Spinner } from '@web/components/spinner';
import { useAdminTopics } from '@web/context/admin-topic-context';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import type { CreateTopicInput } from '@web/lib/admin-topics-api';
import { adminTopicHref } from './AdminTopicTabs';
import { CreateTopicModal } from './CreateTopicModal';
import { RecentTopics } from './RecentTopics';
import { RootTopicList } from './RootTopicList';
import { TopicPicker } from './TopicPicker';

/**
 * The start screen, `/admin/topics`: where the operator chooses what to work
 * on. A search over every topic, *Continuar editando*, the root topics as an
 * ordered list and *Novo tópico raiz*, which opens the topic it creates. It
 * reads the one list `AdminTopicProvider` loaded.
 */
export function TopicsStart() {
  const router = useRouter();
  const client = useApiClient();
  const { nodes, loading, error, refresh } = useAdminTopics();
  const dict = useDict();
  const d = dict.admin.topics;
  const [showCreate, setShowCreate] = useState(false);

  // A new root opens at its own address as soon as it exists.
  async function handleCreate(data: CreateTopicInput) {
    const created = await client.adminTopics.create(data);
    router.push(adminTopicHref(created.id));
  }

  const newRootButton = (
    <Button type="button" variant="primary" size="md" className="min-h-11 flex-shrink-0" onClick={() => setShowCreate(true)}>
      {d.newRootButton}
    </Button>
  );
  const hasTopics = nodes.length > 0;

  let body;
  if (loading) {
    body = (
      <div className="flex flex-1 items-center justify-center py-16" role="status" aria-label={d.start.loading}>
        <Spinner className="h-8 w-8 text-zinc-600" />
      </div>
    );
  } else if (!hasTopics && error) {
    body = (
      <div className="flex flex-col items-center gap-3 py-16 text-center" data-testid="topics-start-error">
        <p role="alert" className="text-sm" style={{ color: 'var(--aq-error)' }}>{error}</p>
        <Button type="button" variant="secondary" size="md" className="min-h-11" onClick={() => void refresh()}>
          {d.start.retry}
        </Button>
      </div>
    );
  } else if (!hasTopics) {
    body = (
      <div
        className="flex flex-col items-center gap-4 rounded-lg border border-dashed px-4 py-12 text-center"
        style={{ borderColor: 'var(--aq-border2)' }}
        data-testid="topics-start-empty"
      >
        <p className="text-sm" style={{ color: 'var(--aq-text2)' }}>{d.empty}</p>
        {newRootButton}
      </div>
    );
  } else {
    body = (
      <>
        {error && <p role="alert" className="text-sm" style={{ color: 'var(--aq-error)' }}>{error}</p>}
        <section data-testid="topics-start-search">
          <TopicPicker topics={nodes} label={d.start.searchLabel} hrefFor={(topic) => adminTopicHref(topic.id)} searchOnly />
        </section>
        <RecentTopics nodes={nodes} />
        <RootTopicList />
      </>
    );
  }

  return (
    <main
      className="flex min-w-0 flex-1 flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--aq-bg)' }}
      data-testid="topics-start"
    >
      <header
        className="flex flex-shrink-0 flex-wrap items-center justify-between gap-3 border-b px-4 py-4 sm:px-6"
        style={{ borderColor: 'var(--aq-border)' }}
      >
        <div className="min-w-0">
          <h1
            className="text-xl font-bold sm:text-[28px]"
            style={{ color: 'var(--aq-text)', fontFamily: "'Space Grotesk', sans-serif", letterSpacing: '-0.5px' }}
          >
            {d.title}
          </h1>
          <p className="text-sm" style={{ color: 'var(--aq-text2)' }}>{d.subtitle}</p>
        </div>
        {hasTopics && newRootButton}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-6">
        <div className="mx-auto flex w-full min-w-0 max-w-4xl flex-col gap-8">{body}</div>
      </div>

      {showCreate && (
        <CreateTopicModal parentId={null} onSubmit={handleCreate} onClose={() => setShowCreate(false)} />
      )}
    </main>
  );
}
