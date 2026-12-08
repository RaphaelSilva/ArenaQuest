'use client';

export const runtime = 'edge';

import { use, useMemo, type ReactNode } from 'react';
import { TopicPageProvider, useTopicPageState } from '@web/context/topic-page-context';
import { useDict } from '@web/context/dict-context';
import { TopicHeader } from '@web/components/catalog/TopicHeader';
import { BadgesStrip } from '@web/components/catalog/BadgesStrip';
import { CatalogBreadcrumb } from '@web/components/catalog/CatalogBreadcrumb';
import { MainPaneSkeleton } from '@web/components/catalog/MainPaneSkeleton';
import { TopicTabs } from '@web/components/catalog/TopicTabs';
import { Discussion } from '@web/components/catalog/Discussion';

type CatalogTopicLayoutProps = {
  params: Promise<{ id: string }>;
  children: ReactNode;
};

/**
 * The fluid shell (RFC 0028 §6). The width bands follow the width available to
 * the page, not the viewport: from `lg` the catalog layout shows a 280 px
 * sidebar, so "1024 px available" is a 1304 px viewport and "1536 px
 * available" is an 1816 px one. Below that the shell is full width with
 * gutters; then it grows up to 1200 px, and stops at 1440 px.
 */
const SHELL_CLASS =
  'mx-auto w-full px-4 py-8 md:px-6 min-[1304px]:max-w-[1200px] min-[1304px]:px-10 min-[1816px]:max-w-[1440px]';

/**
 * The topic shell: breadcrumb, header, the tab block (tab bar + the active
 * tab's route) and, as a sibling below it, the discussion block. The shell is
 * outside the route segment that changes with the tab, so the discussion is
 * never remounted by a tab change and a half-written comment survives it.
 */
function TopicShell({ children }: { children: ReactNode }) {
  const dict = useDict();
  const state = useTopicPageState();

  const trail = state.status === 'ready' ? state.data.trail : null;
  const breadcrumbItems = useMemo(() => {
    const root = { label: dict.catalog.breadcrumb.catalogue, href: '/catalog' };
    const trailItems = (trail ?? []).map((t, i, all) => ({
      label: t.title,
      href: i === all.length - 1 ? undefined : `/catalog/${t.id}`,
    }));
    return [root, ...trailItems];
  }, [trail, dict]);

  if (state.status === 'loading') {
    return (
      <div className={SHELL_CLASS}>
        <MainPaneSkeleton />
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="flex h-full min-h-[50vh] flex-col items-center justify-center p-8 text-center">
        <p className="text-sm" style={{ color: 'var(--aq-error)' }}>{state.message}</p>
      </div>
    );
  }

  const { topicId, topic, totalInBranch, progressMap, badges } = state.data;

  // Progress computations
  const subtopicTotal = topic.children.length;
  const subtopicDone = topic.children.filter(
    (c) => (progressMap.get(c.id) ?? 'not_started') === 'completed',
  ).length;
  const pct = subtopicTotal > 0 ? Math.round((subtopicDone / subtopicTotal) * 100) : 0;

  return (
    <div className={SHELL_CLASS}>
      {/* Breadcrumb */}
      <CatalogBreadcrumb items={breadcrumbItems} backHref="/catalog" />

      {/* Topic header */}
      <TopicHeader topic={topic} trail={state.data.trail} totalInBranch={totalInBranch} />

      {/* Progress bar */}
      <div className="mb-8">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="text-[13px] font-semibold" style={{ color: 'var(--aq-text2)', fontFamily: "'Space Grotesk', sans-serif" }}>
            {dict.catalog.topicPage.progress}
          </span>
          <strong className="text-[13px]" style={{ color: 'var(--aq-accent)' }}>{pct}%</strong>
        </div>
        <div
          className="overflow-hidden rounded-[10px]"
          style={{ height: 10, background: 'var(--aq-bg3)', border: '1px solid var(--aq-border)' }}
        >
          <div
            className="h-full rounded-[10px] transition-all duration-700"
            style={{
              width: `${pct}%`,
              background: 'linear-gradient(90deg, var(--aq-accent), var(--aq-accent2))',
            }}
          />
        </div>
      </div>

      {/* Badges strip */}
      {badges.length > 0 && <BadgesStrip badges={badges} />}

      {/* Tab block: the bar and the active tab's route */}
      <div className="mb-8">
        <TopicTabs />
        <div className="min-w-0 pt-6">{children}</div>
      </div>

      {/* Discussion block: a sibling of the tab block, present under every tab */}
      {topic.parentId !== null && <Discussion topicId={topicId} />}
    </div>
  );
}

/** `/catalog/[id]` and its tab routes — loads the topic once for all of them. */
export default function CatalogTopicLayout({ params, children }: CatalogTopicLayoutProps) {
  const { id } = use(params);
  return (
    <TopicPageProvider topicId={id}>
      <TopicShell>{children}</TopicShell>
    </TopicPageProvider>
  );
}
