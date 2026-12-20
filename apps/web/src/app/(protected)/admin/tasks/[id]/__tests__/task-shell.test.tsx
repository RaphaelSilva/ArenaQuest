/**
 * `/admin/tasks/{id}` — the shell: path, title and translated status, the tab
 * bar, the not-found state, the access rule and the two load requests.
 */
import type { ReactNode } from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dictPt } from '@web/i18n/dict-pt';
import { AdminTasksApiError } from '@web/lib/admin-tasks-api';

const mocks = vi.hoisted(() => ({
  client: {
    adminTasks: { getById: vi.fn(), update: vi.fn() },
    adminTopics: { list: vi.fn() },
  },
  replace: vi.fn(),
  auth: { isLoading: false, canAccess: true },
  pathname: '/admin/tasks/kata',
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mocks.replace, push: vi.fn() }),
  usePathname: () => mocks.pathname,
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode; [key: string]: unknown }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));
vi.mock('@web/hooks/use-auth', () => ({
  useAuth: () => ({ isLoading: mocks.auth.isLoading }),
  useHasRole: () => mocks.auth.canAccess,
}));
vi.mock('@web/context/auth-context', async () => {
  const actual = await vi.importActual('@web/context/auth-context');
  return { ...actual, useApiClient: () => mocks.client };
});

import { ADMIN_TASK_TABS } from '@web/components/admin/tasks/AdminTaskTabs';
import AdminTaskContentPage from '../page';
import { KATA, renderTaskRoute, task } from './fixtures';

const d = dictPt.admin.tasks;

function hrefs(container: HTMLElement) {
  return Array.from(container.querySelectorAll('a')).map((a) => [a.textContent, a.getAttribute('href')]);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth = { isLoading: false, canAccess: true };
  mocks.pathname = '/admin/tasks/kata';
  mocks.client.adminTasks.getById.mockResolvedValue(KATA);
  mocks.client.adminTopics.list.mockResolvedValue([]);
});

describe('admin task shell', () => {
  it('parity #16 — shows the path with a link to the start screen, the title and the translated status', async () => {
    await renderTaskRoute('kata', <AdminTaskContentPage />);

    const path = await screen.findByRole('navigation', { name: d.shell.pathLabel });
    expect(hrefs(within(path).getByTestId('task-path-segments'))).toEqual([[d.shell.pathRoot, '/admin/tasks']]);
    expect(within(path).getByText('Kata do mês')).toHaveAttribute('aria-current', 'page');
    // Under 640 px the path is one back link to the start screen.
    const back = within(path).getByTestId('task-path-back');
    expect(back).toHaveAttribute('href', '/admin/tasks');
    expect(back).toHaveTextContent(d.shell.backToStart);
    expect(back.className).toContain('min-h-11');

    expect(screen.getByRole('heading', { level: 1, name: 'Kata do mês' })).toBeInTheDocument();
    expect(screen.getByText(d.status.published)).toBeInTheDocument();
    expect(screen.queryByText('published')).not.toBeInTheDocument();
  });

  it.each([
    ['draft', d.status.draft],
    ['archived', d.status.archived],
  ] as const)('shows the %s status in the build language, never the raw value', async (status, label) => {
    mocks.client.adminTasks.getById.mockResolvedValue(task({ status }));
    await renderTaskRoute('kata', <AdminTaskContentPage />);

    expect(await screen.findByText(label)).toBeInTheDocument();
    expect(screen.queryByText(status)).not.toBeInTheDocument();
  });

  it('lists only the tabs whose route exists — Conteúdo, active at the base address, with a 44 px target, then Etapas, Tópicos and Ajustes', async () => {
    await renderTaskRoute('kata', <AdminTaskContentPage />);

    const tabs = await screen.findByRole('navigation', { name: d.tabs.navLabel });
    expect(hrefs(tabs)).toEqual([
      [d.tabs.content, '/admin/tasks/kata'],
      [d.tabs.stages, '/admin/tasks/kata/stages'],
      [d.tabs.topics, '/admin/tasks/kata/topics'],
      [d.tabs.settings, '/admin/tasks/kata/settings'],
    ]);
    const link = within(tabs).getByRole('link', { name: d.tabs.content });
    expect(link).toHaveAttribute('aria-current', 'page');
    expect(link.className).toContain('min-h-11');
  });

  it('keeps the tab table in its fixed order: Conteúdo, Etapas, Tópicos, Ajustes', () => {
    expect(ADMIN_TASK_TABS.map((tab) => tab.key)).toEqual(['content', 'stages', 'topics', 'settings']);
    expect(ADMIN_TASK_TABS[0].segment).toBeNull();
  });

  it('shows the not-found state with a link to /admin/tasks for an id that matches no task', async () => {
    mocks.client.adminTasks.getById.mockRejectedValue(new AdminTasksApiError('NotFound', 404));
    await renderTaskRoute('made-up', <AdminTaskContentPage />);

    expect(await screen.findByRole('heading', { name: d.notFound.title })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: d.notFound.backLink })).toHaveAttribute('href', '/admin/tasks');
    expect(screen.queryByLabelText(d.detail.titleLabel)).not.toBeInTheDocument();
  });

  it('shows the load failure with the way back when the task request fails', async () => {
    mocks.client.adminTasks.getById.mockRejectedValue(new AdminTasksApiError('GET_FAILED', 500));
    await renderTaskRoute('kata', <AdminTaskContentPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent(d.errors.failedLoadDetail);
    expect(screen.getByRole('link', { name: d.notFound.backLink })).toHaveAttribute('href', '/admin/tasks');
  });

  it('sends any other role to the dashboard without requesting anything', async () => {
    mocks.auth.canAccess = false;
    await renderTaskRoute('kata', <AdminTaskContentPage />);

    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/dashboard'));
    expect(mocks.client.adminTasks.getById).not.toHaveBeenCalled();
    expect(mocks.client.adminTopics.list).not.toHaveBeenCalled();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('parity #16 — opens the task named in the address with exactly one GET /admin/tasks/{id} and one GET /admin/topics', async () => {
    await renderTaskRoute('kata', <AdminTaskContentPage />);

    await screen.findByLabelText(d.detail.titleLabel);
    expect(mocks.client.adminTasks.getById).toHaveBeenCalledTimes(1);
    expect(mocks.client.adminTasks.getById).toHaveBeenCalledWith('kata');
    expect(mocks.client.adminTopics.list).toHaveBeenCalledTimes(1);
  });
});
