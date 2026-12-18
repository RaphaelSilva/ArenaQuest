'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useDict } from '@web/context/dict-context';

export type AdminTopicTabKey = 'content' | 'media' | 'subtopics' | 'settings';

export type AdminTopicTab = {
  key: AdminTopicTabKey;
  /** The route segment under `/admin/topics/{id}`; `null` is the topic's own address. */
  segment: string | null;
  /** Whether the tab's route exists yet. Only these are listed in the bar. */
  routeExists: boolean;
};

/**
 * The topic tabs in their fixed order (RFC 0029 §1): *Conteúdo*, *Mídia*,
 * *Subtópicos*, *Ajustes*. The bar lists only the entries whose route exists;
 * a task that ships a tab's route flips its `routeExists`.
 */
export const ADMIN_TOPIC_TABS: readonly AdminTopicTab[] = [
  { key: 'content', segment: null, routeExists: true },
  { key: 'media', segment: 'media', routeExists: false },
  { key: 'subtopics', segment: 'subtopics', routeExists: false },
  { key: 'settings', segment: 'settings', routeExists: false },
];

/** The address of a topic's page; the start screen for no id. */
export function adminTopicHref(topicId: string | null): string {
  return topicId ? `/admin/topics/${topicId}` : '/admin/topics';
}

/** The address of a tab. *Conteúdo* is the topic's own address. */
export function adminTopicTabHref(topicId: string, tab: AdminTopicTabKey): string {
  const segment = ADMIN_TOPIC_TABS.find((t) => t.key === tab)?.segment ?? null;
  const base = adminTopicHref(topicId);
  return segment ? `${base}/${segment}` : base;
}

/** The tab an address shows; anything that is not a known segment is *Conteúdo*. */
export function activeAdminTopicTab(pathname: string | null, topicId: string): AdminTopicTabKey {
  const base = adminTopicHref(topicId);
  const rest = pathname && pathname.startsWith(base) ? pathname.slice(base.length) : '';
  const segment = rest.split('/').filter(Boolean)[0];
  return ADMIN_TOPIC_TABS.find((t) => t.segment !== null && t.segment === segment)?.key ?? 'content';
}

/**
 * The topic shell's tab bar. Tabs are addresses, so this is a `<nav>` of
 * links with `aria-current="page"` on the active one — not an ARIA tablist.
 * Targets are 44 px tall and the bar scrolls sideways when labels do not fit.
 */
export function AdminTopicTabs({ topicId }: { topicId: string }) {
  const dict = useDict();
  const d = dict.admin.topics.tabs;
  const pathname = usePathname();
  const active = activeAdminTopicTab(pathname, topicId);

  return (
    <nav
      aria-label={d.navLabel}
      className="-mb-px flex overflow-x-auto"
      data-testid="admin-topic-tabs"
    >
      {ADMIN_TOPIC_TABS.filter((tab) => tab.routeExists).map((tab) => {
        const selected = tab.key === active;
        return (
          <Link
            key={tab.key}
            href={adminTopicTabHref(topicId, tab.key)}
            aria-current={selected ? 'page' : undefined}
            className="flex min-h-11 flex-shrink-0 items-center whitespace-nowrap border-b-2 px-3 text-sm font-semibold transition-colors duration-150 hover:text-[var(--aq-text)] sm:px-4"
            style={{
              borderColor: selected ? 'var(--aq-accent)' : 'transparent',
              color: selected ? 'var(--aq-accent)' : 'var(--aq-text2)',
            }}
          >
            {d[tab.key]}
          </Link>
        );
      })}
    </nav>
  );
}
