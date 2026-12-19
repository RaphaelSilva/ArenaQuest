/**
 * `TabBar` — the backoffice tab bar renders whatever tab table its caller
 * passes: links in the table's order, the active one marked as the current
 * page. `activeTabKey` reads the active tab off an address.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TabBar, activeTabKey, type TabBarTab } from '../TabBar';

// Not the topic tabs: a different menu's table.
const TABS: TabBarTab[] = [
  { key: 'content', href: '/admin/tasks/t1', label: 'Conteúdo' },
  { key: 'stages', href: '/admin/tasks/t1/stages', label: 'Etapas' },
  { key: 'settings', href: '/admin/tasks/t1/settings', label: 'Ajustes' },
];

describe('TabBar', () => {
  it('renders the table it is given as links, in order, under the nav label', () => {
    render(<TabBar tabs={TABS} activeKey="stages" navLabel="Seções da tarefa" testId="task-tabs" />);

    const nav = screen.getByRole('navigation', { name: 'Seções da tarefa' });
    expect(nav).toHaveAttribute('data-testid', 'task-tabs');
    const links = within(nav).getAllByRole('link');
    expect(links.map((el) => el.textContent)).toEqual(['Conteúdo', 'Etapas', 'Ajustes']);
    expect(links.map((el) => el.getAttribute('href'))).toEqual(TABS.map((tab) => tab.href));
  });

  it('marks only the active tab as the current page, on 44 px targets', () => {
    render(<TabBar tabs={TABS} activeKey="stages" navLabel="Seções da tarefa" />);

    expect(screen.getByRole('link', { name: 'Etapas' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Conteúdo' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Ajustes' })).not.toHaveAttribute('aria-current');
    for (const link of screen.getAllByRole('link')) expect(link).toHaveClass('min-h-11');
  });

  it('renders nothing but the nav for an empty table', () => {
    render(<TabBar tabs={[]} activeKey={undefined} navLabel="Seções" />);

    expect(screen.getByRole('navigation', { name: 'Seções' })).toBeEmptyDOMElement();
  });
});

describe('activeTabKey', () => {
  it('is the tab whose address the path is, or is under', () => {
    expect(activeTabKey('/admin/tasks/t1/stages', TABS)).toBe('stages');
    expect(activeTabKey('/admin/tasks/t1/settings/extra', TABS)).toBe('settings');
  });

  it('falls back to the first tab — the base address', () => {
    expect(activeTabKey('/admin/tasks/t1', TABS)).toBe('content');
    expect(activeTabKey('/admin/tasks/t1/unknown', TABS)).toBe('content');
    expect(activeTabKey('/admin/tasks/t1/stagesx', TABS)).toBe('content');
    expect(activeTabKey(null, TABS)).toBe('content');
    expect(activeTabKey('/anywhere', [])).toBeUndefined();
  });
});
