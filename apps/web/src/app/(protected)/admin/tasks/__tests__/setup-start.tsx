import { render, screen, within } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';
import { DictProvider } from '@web/context/dict-context';
import { dictPt } from '@web/i18n/dict-pt';
import type { Task, TaskStatus } from '@web/lib/admin-tasks-api';
import AdminTasksPage from '../page';

const d = dictPt.admin.tasks;
type User = ReturnType<typeof userEvent.setup>;

export function task(id: string, title: string, status: TaskStatus = 'draft', updatedAt = '2026-01-01T00:00:00Z'): Task {
  return { id, title, description: '', status, createdBy: 'u1', createdAt: '2026-01-01T00:00:00Z', updatedAt };
}

/** Two live tasks around an archived one, so the grouping is not the API's order. */
export const KIHON = task('t1', 'Kihon — sequência', 'draft');
export const OLD = task('t2', 'Aquecimento 2025', 'archived');
export const CHUDAN = task('t3', 'Demonstração de Chūdan Tsuki', 'published');
export const TASKS: Task[] = [KIHON, OLD, CHUDAN];

/** Renders `/admin/tasks` in Portuguese — the default language. */
export function renderStart() {
  return render(
    <DictProvider value={dictPt}>
      <AdminTasksPage />
    </DictProvider>,
  );
}

export const rows = () => screen.queryAllByTestId('task-row');
/** The titles listed, top to bottom. */
export const rowTitles = () => rows().map((row) => within(row).getAllByRole('link')[0].querySelector('span')!.textContent);
export const rowOf = (title: string) =>
  rows().find((row) => within(row).queryByRole('button', { name: d.start.rowMenuLabel(title) }))!;

export async function openRowMenu(user: User, title: string) {
  await user.click(within(rowOf(title)).getByRole('button', { name: d.start.rowMenuLabel(title) }));
  return screen.getByRole('menu');
}

export async function chooseRowAction(user: User, title: string, label: string) {
  await user.click(within(await openRowMenu(user, title)).getByRole('menuitem', { name: label }));
}
