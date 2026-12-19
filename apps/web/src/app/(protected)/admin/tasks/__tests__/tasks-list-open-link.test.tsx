/**
 * `/admin/tasks` — the old list, kept until M34 Task 06: each row gains a link
 * to the task's address and the screen keeps selecting a task as before.
 */
import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DictProvider } from '@web/context/dict-context';
import { dictPt } from '@web/i18n/dict-pt';
import type { Task } from '@web/lib/admin-tasks-api';

const mocks = vi.hoisted(() => ({
  client: {
    adminTasks: { list: vi.fn(), getById: vi.fn() },
    adminTopics: { list: vi.fn() },
  },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode; [key: string]: unknown }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));
vi.mock('@web/hooks/use-auth', () => ({
  useAuth: () => ({ isLoading: false }),
  useHasRole: () => true,
}));
vi.mock('@web/context/auth-context', async () => {
  const actual = await vi.importActual('@web/context/auth-context');
  return { ...actual, useApiClient: () => mocks.client };
});

import AdminTasksPage from '../page';

const d = dictPt.admin.tasks;

function task(id: string, title: string): Task {
  return {
    id,
    title,
    description: '',
    status: 'draft',
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };
}

const TASKS = [task('t1', 'Kata do mês'), task('t2', 'Kihon')];

function renderList() {
  return render(
    <DictProvider value={dictPt}>
      <AdminTasksPage />
    </DictProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.client.adminTasks.list.mockResolvedValue(TASKS);
  mocks.client.adminTasks.getById.mockImplementation(async (id: string) => ({
    ...TASKS.find((t) => t.id === id)!,
    stages: [],
    taskTopicIds: [],
    stageTopicIds: {},
  }));
  mocks.client.adminTopics.list.mockResolvedValue([]);
});

describe('old admin task list', () => {
  it('parity #16 — every row has a link to /admin/tasks/{id}', async () => {
    renderList();

    for (const t of TASKS) {
      const link = await screen.findByRole('link', { name: d.openTask(t.title) });
      expect(link).toHaveAttribute('href', `/admin/tasks/${t.id}`);
      expect(link.className).toContain('min-h-11');
    }
  });

  it('following the link does not select the row in the old editor', async () => {
    renderList();
    const link = await screen.findByRole('link', { name: d.openTask('Kihon') });
    link.addEventListener('click', (e) => e.preventDefault()); // jsdom does not implement navigation

    fireEvent.click(link);

    expect(mocks.client.adminTasks.getById).not.toHaveBeenCalled();
  });

  it('parity #1 — the old screen still opens a task in its own editor from the row', async () => {
    renderList();

    fireEvent.click(await screen.findByRole('button', { name: 'Kihon' }));

    await waitFor(() => expect(mocks.client.adminTasks.getById).toHaveBeenCalledWith('t2'));
    expect(await screen.findByRole('heading', { level: 2, name: 'Kihon' })).toBeInTheDocument();
  });
});
