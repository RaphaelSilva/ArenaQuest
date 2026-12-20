'use client';

import Link from 'next/link';

export type TabBarTab = {
  key: string;
  /** The tab's address. The first tab of a table is the item's own address. */
  href: string;
  label: string;
};

/**
 * The tab an address shows: the one whose address the path is, or is under.
 * The first tab is the item's base address, so it is also the answer for
 * anything that matches no other tab.
 */
export function activeTabKey(pathname: string | null, tabs: readonly TabBarTab[]): string | undefined {
  const [base, ...others] = tabs;
  if (!base) return undefined;
  const match = others.find((tab) => pathname === tab.href || pathname?.startsWith(`${tab.href}/`));
  return (match ?? base).key;
}

type TabBarProps = {
  tabs: readonly TabBarTab[];
  activeKey: string | undefined;
  /** The `<nav>`'s accessible name. */
  navLabel: string;
  testId?: string;
};

/**
 * A backoffice item's tab bar. Tabs are addresses, so this is a `<nav>` of
 * links with `aria-current="page"` on the active one — not an ARIA tablist.
 * Targets are 44 px tall and the bar scrolls sideways when labels do not fit.
 * The caller owns the tab table; the bar knows no route.
 */
export function TabBar({ tabs, activeKey, navLabel, testId }: TabBarProps) {
  return (
    <nav
      aria-label={navLabel}
      className="-mb-px flex overflow-x-auto"
      data-testid={testId}
    >
      {tabs.map((tab) => {
        const selected = tab.key === activeKey;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={selected ? 'page' : undefined}
            className="flex min-h-11 flex-shrink-0 items-center whitespace-nowrap border-b-2 px-3 text-sm font-semibold transition-colors duration-150 hover:text-[var(--aq-text)] sm:px-4"
            style={{
              borderColor: selected ? 'var(--aq-accent)' : 'transparent',
              color: selected ? 'var(--aq-accent)' : 'var(--aq-text2)',
            }}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
