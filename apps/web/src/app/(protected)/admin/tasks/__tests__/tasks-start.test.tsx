/**
 * `/admin/tasks` — the start screen: search, the status filter, the rows, the
 * archived group and its toggle, and the loading, empty and failed states.
 * "parity #N" is the row of RFC 0030 *Capability parity*.
 */
import type { ReactNode } from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SHOW_ARCHIVED_KEY } from '@web/components/admin/shared/use-show-archived';
import { dictPt } from '@web/i18n/dict-pt';

const mocks = vi.hoisted(() => ({
  client: { adminTasks: { list: vi.fn(), getById: vi.fn(), create: vi.fn(), update: vi.fn(), archive: vi.fn() } },
  router: { replace: vi.fn(), push: vi.fn() },
  canAccess: true,
}));

vi.mock('next/navigation', () => ({ useRouter: () => mocks.router }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode; [key: string]: unknown }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));
vi.mock('@web/hooks/use-auth', () => ({
  useAuth: () => ({ isLoading: false }),
  useHasRole: () => mocks.canAccess,
}));
vi.mock('@web/context/auth-context', async () => {
  const actual = await vi.importActual('@web/context/auth-context');
  return { ...actual, useApiClient: () => mocks.client };
});

import { CHUDAN, KIHON, OLD, TASKS, renderStart, rowOf, rowTitles, rows } from './setup-start';

const d = dictPt.admin.tasks;
const searchBox = () => screen.getByRole('searchbox', { name: d.start.searchLabel });
const filter = (label: string) =>
  within(screen.getByRole('group', { name: d.start.filterLabel })).getByRole('button', { name: label });
const loaded = () => screen.findByTestId('tasks-start-list');

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  mocks.canAccess = true;
  mocks.client.adminTasks.list.mockResolvedValue(TASKS);
});

describe('admin tasks start screen', () => {
  it('parity #1 — lists every task, the live ones first and the archived group after, dimmed', async () => {
    renderStart();
    await loaded();

    expect(rowTitles()).toEqual([KIHON.title, CHUDAN.title, OLD.title]);
    const archived = screen.getByTestId('tasks-start-archived');
    expect(within(archived).getAllByTestId('task-row')).toHaveLength(1);
    expect(rowOf(OLD.title).querySelector('.opacity-50')).not.toBeNull();
    expect(rowOf(KIHON.title).querySelector('.opacity-50')).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: d.start.archivedHeading })).toBeInTheDocument();
  });

  it('parity #1 · parity #16 — a row shows the title as a link to /admin/tasks/{id}, the translated status and the last update', async () => {
    mocks.client.adminTasks.list.mockResolvedValue([
      { ...CHUDAN, updatedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000 - 60_000).toISOString() },
    ]);
    renderStart();
    await loaded();

    const row = rowOf(CHUDAN.title);
    const link = within(row).getAllByRole('link')[0];
    expect(link).toHaveAttribute('href', `/admin/tasks/${CHUDAN.id}`);
    expect(link).toHaveTextContent(CHUDAN.title);
    expect(link.className).toContain('min-h-11');
    expect(within(row).getByText(d.status.published)).toBeInTheDocument();
    expect(within(row).queryByText('published')).toBeNull();
    expect(within(row).getByText(d.start.updated.days(2))).toBeInTheDocument();
  });

  it('shows no editor pane and no "Continuar editando", and reads no task detail', async () => {
    renderStart();
    await loaded();

    expect(screen.queryByRole('textbox', { name: d.detail.titleLabel })).toBeNull();
    expect(screen.queryByText(dictPt.admin.topics.start.recentHeading)).toBeNull();
    expect(mocks.client.adminTasks.getById).not.toHaveBeenCalled();
  });

  it('parity #1 — search ignores case and accents and sends no request per keystroke', async () => {
    const user = userEvent.setup();
    renderStart();
    await loaded();

    await user.type(searchBox(), 'CHUDAN');
    expect(rowTitles()).toEqual([CHUDAN.title]);

    await user.clear(searchBox());
    await user.type(searchBox(), 'sequencia');
    expect(rowTitles()).toEqual([KIHON.title]);
    expect(mocks.client.adminTasks.list).toHaveBeenCalledTimes(1);
  });

  it('a search with no match says so', async () => {
    const user = userEvent.setup();
    renderStart();
    await loaded();

    await user.type(searchBox(), 'zzz');

    expect(rows()).toHaveLength(0);
    expect(screen.getByTestId('tasks-start-no-match')).toHaveTextContent(d.start.noMatch);
  });

  it('parity #1 — the status filter lists only tasks in that status, without a request', async () => {
    const user = userEvent.setup();
    renderStart();
    await loaded();
    expect(filter(d.start.filterAll)).toHaveAttribute('aria-pressed', 'true');

    await user.click(filter(d.status.draft));
    expect(rowTitles()).toEqual([KIHON.title]);
    await user.click(filter(d.status.published));
    expect(rowTitles()).toEqual([CHUDAN.title]);
    await user.click(filter(d.status.archived));
    expect(rowTitles()).toEqual([OLD.title]);
    await user.click(filter(d.start.filterAll));
    expect(rows()).toHaveLength(3);

    expect(mocks.client.adminTasks.list).toHaveBeenCalledTimes(1);
    expect(mocks.client.adminTasks.list).toHaveBeenCalledWith();
  });

  it('the toggle hides the archived group and the choice survives a reload, in the store the topic screens use', async () => {
    const user = userEvent.setup();
    const first = renderStart();
    await loaded();

    await user.click(screen.getByRole('checkbox', { name: d.start.showArchived }));

    expect(rowTitles()).toEqual([KIHON.title, CHUDAN.title]);
    expect(window.localStorage.getItem(SHOW_ARCHIVED_KEY)).toBe('false');

    first.unmount();
    renderStart();
    await loaded();
    expect(rowTitles()).toEqual([KIHON.title, CHUDAN.title]);
    expect(screen.getByRole('checkbox', { name: d.start.showArchived })).not.toBeChecked();

    // Asking for archived tasks by status lists them even while the group is hidden.
    await user.click(filter(d.status.archived));
    expect(rowTitles()).toEqual([OLD.title]);
  });

  it('with no tasks shows the empty state with Nova tarefa', async () => {
    mocks.client.adminTasks.list.mockResolvedValue([]);
    renderStart();

    const empty = await screen.findByTestId('tasks-start-empty');
    expect(empty).toHaveTextContent(d.empty);
    expect(within(empty).getByRole('button', { name: d.newButton })).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('a failed load shows an error with a retry that reads the list again', async () => {
    const user = userEvent.setup();
    mocks.client.adminTasks.list.mockRejectedValueOnce(new Error('LIST_FAILED'));
    renderStart();

    const failed = await screen.findByTestId('tasks-start-error');
    expect(within(failed).getByRole('alert')).toHaveTextContent(d.errorLoading);
    expect(failed).not.toHaveTextContent('LIST_FAILED');

    await user.click(within(failed).getByRole('button', { name: d.start.retry }));

    await loaded();
    expect(rows()).toHaveLength(3);
    expect(mocks.client.adminTasks.list).toHaveBeenCalledTimes(2);
  });

  it('a role that may not author is sent to the dashboard and requests nothing', async () => {
    mocks.canAccess = false;
    renderStart();

    await waitFor(() => expect(mocks.router.replace).toHaveBeenCalledWith('/dashboard'));
    expect(screen.queryByTestId('tasks-start')).toBeNull();
    expect(mocks.client.adminTasks.list).not.toHaveBeenCalled();
  });
});
