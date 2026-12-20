'use client';

import { usePathname } from 'next/navigation';
import { TabBar, activeTabKey, type TabBarTab } from '@web/components/admin/shared/TabBar';
import { useDict } from '@web/context/dict-context';

export type AdminEventTabKey = 'content' | 'audience';

export type AdminEventTab = {
  key: AdminEventTabKey;
  /** The route segment under `/admin/events/{id}`; `null` is the event's own address. */
  segment: string | null;
  /** Whether the tab's route exists yet. Only these are listed in the bar. */
  routeExists: boolean;
};

/**
 * The event tabs in their fixed order (RFC 0032): *Conteúdo*, *Público*,
 * *Flyer*, *Ajustes*, then *Cobranças* for `admin` only. The bar lists only the
 * entries whose route exists; a task that ships a tab's route adds its entry.
 */
export const ADMIN_EVENT_TABS: readonly AdminEventTab[] = [
  { key: 'content', segment: null, routeExists: true },
  { key: 'audience', segment: 'audience', routeExists: true },
];

/** The address of an event's page; the start screen for no id. */
export function adminEventHref(eventId: string | null): string {
  return eventId ? `/admin/events/${eventId}` : '/admin/events';
}

/** The address of a tab. *Conteúdo* is the event's own address. */
export function adminEventTabHref(eventId: string, tab: AdminEventTabKey): string {
  const segment = ADMIN_EVENT_TABS.find((t) => t.key === tab)?.segment ?? null;
  const base = adminEventHref(eventId);
  return segment ? `${base}/${segment}` : base;
}

/** The event shell's tab bar: the shared `TabBar` over the event tab table. */
export function AdminEventTabs({ eventId }: { eventId: string }) {
  const dict = useDict();
  const d = dict.admin.events.tabs;
  const pathname = usePathname();
  const tabs: TabBarTab[] = ADMIN_EVENT_TABS.filter((tab) => tab.routeExists).map((tab) => ({
    key: tab.key,
    href: adminEventTabHref(eventId, tab.key),
    label: d[tab.key],
  }));

  return (
    <TabBar
      tabs={tabs}
      activeKey={activeTabKey(pathname, tabs)}
      navLabel={d.navLabel}
      testId="admin-event-tabs"
    />
  );
}
