'use client';

import { usePathname } from 'next/navigation';
import { TabBar, activeTabKey, type TabBarTab } from '@web/components/admin/shared/TabBar';
import { useDict } from '@web/context/dict-context';

export type AdminTaskTabKey = 'content' | 'stages' | 'topics' | 'settings';

export type AdminTaskTab = {
  key: AdminTaskTabKey;
  /** The route segment under `/admin/tasks/{id}`; `null` is the task's own address. */
  segment: string | null;
  /** Whether the tab's route exists yet. Only these are listed in the bar. */
  routeExists: boolean;
};

/**
 * The task tabs in their fixed order (RFC 0030): *Conteúdo*, *Etapas*,
 * *Tópicos*, *Ajustes*. The bar lists only the entries whose route exists;
 * a task that ships a tab's route flips its `routeExists`.
 */
export const ADMIN_TASK_TABS: readonly AdminTaskTab[] = [
  { key: 'content', segment: null, routeExists: true },
  { key: 'stages', segment: 'stages', routeExists: false },
  { key: 'topics', segment: 'topics', routeExists: false },
  { key: 'settings', segment: 'settings', routeExists: false },
];

/** The address of a task's page; the start screen for no id. */
export function adminTaskHref(taskId: string | null): string {
  return taskId ? `/admin/tasks/${taskId}` : '/admin/tasks';
}

/** The address of a tab. *Conteúdo* is the task's own address. */
export function adminTaskTabHref(taskId: string, tab: AdminTaskTabKey): string {
  const segment = ADMIN_TASK_TABS.find((t) => t.key === tab)?.segment ?? null;
  const base = adminTaskHref(taskId);
  return segment ? `${base}/${segment}` : base;
}

/**
 * The task shell's tab bar: the shared `TabBar` over the task tab table.
 * Only the tabs whose route exists are listed.
 */
export function AdminTaskTabs({ taskId }: { taskId: string }) {
  const dict = useDict();
  const d = dict.admin.tasks.tabs;
  const pathname = usePathname();
  const tabs: TabBarTab[] = ADMIN_TASK_TABS.filter((tab) => tab.routeExists).map((tab) => ({
    key: tab.key,
    href: adminTaskTabHref(taskId, tab.key),
    label: d[tab.key],
  }));

  return (
    <TabBar
      tabs={tabs}
      activeKey={activeTabKey(pathname, tabs)}
      navLabel={d.navLabel}
      testId="admin-task-tabs"
    />
  );
}
