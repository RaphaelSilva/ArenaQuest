/**
 * The shell's task actions menu: *Renomear* (a `PATCH` of the title alone),
 * *Arquivar* (asks, then one `DELETE`) and *Copiar ID* — and what the tab
 * underneath does when the task changes from the menu. "parity #N" is the row
 * of RFC 0030 *Capability parity*.
 */
import type { ReactNode } from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dictPt } from '@web/i18n/dict-pt';
import { AdminTasksApiError } from '@web/lib/admin-tasks-api';

const mocks = vi.hoisted(() => ({
  client: {
    adminTasks: { getById: vi.fn(), update: vi.fn(), archive: vi.fn() },
    adminTopics: { list: vi.fn() },
  },
  pathname: '/admin/tasks/kata',
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => mocks.pathname,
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

import AdminTaskContentPage from '../page';
import AdminTaskSettingsPage from '../settings/page';
import { KATA, renderTaskRoute, task } from './fixtures';

const d = dictPt.admin.tasks;
const confirmLabels = dictPt.admin.topics.confirm;

async function openMenu(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: d.actions.menuLabel }));
  return screen.getByRole('menu', { name: d.actions.menuLabel });
}
const choose = async (user: ReturnType<typeof userEvent.setup>, label: string) =>
  user.click(within(await openMenu(user)).getByRole('menuitem', { name: label }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.pathname = '/admin/tasks/kata';
  mocks.client.adminTasks.getById.mockResolvedValue(KATA);
  mocks.client.adminTasks.update.mockResolvedValue(KATA);
  mocks.client.adminTasks.archive.mockResolvedValue(undefined);
  mocks.client.adminTopics.list.mockResolvedValue([]);
});

describe('task actions menu', () => {
  it('lists Renomear, Arquivar and Copiar ID', async () => {
    const user = userEvent.setup();
    await renderTaskRoute('kata', <AdminTaskContentPage />);

    const menu = await openMenu(user);
    expect(within(menu).getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      d.actions.rename, d.actions.archive, d.actions.copyId,
    ]);
  });

  it('parity #14 — does not offer Arquivar on an archived task', async () => {
    const user = userEvent.setup();
    mocks.client.adminTasks.getById.mockResolvedValue(task({ status: 'archived' }));
    await renderTaskRoute('kata', <AdminTaskContentPage />);

    const menu = await openMenu(user);
    expect(within(menu).getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      d.actions.rename, d.actions.copyId,
    ]);
  });

  it('opens with the keyboard alone, and Escape in the rename dialog closes it without a request', async () => {
    const user = userEvent.setup();
    await renderTaskRoute('kata', <AdminTaskContentPage />);

    (await screen.findByRole('button', { name: d.actions.menuLabel })).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('menuitem', { name: d.actions.rename })).toHaveFocus();
    await user.keyboard('{Enter}');

    const dialog = await screen.findByRole('dialog', { name: d.actions.renameHeading });
    const input = within(dialog).getByLabelText(d.detail.titleLabel);
    expect(input).toHaveValue('Kata do mês');
    await waitFor(() => expect(input).toHaveFocus());
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mocks.client.adminTasks.update).not.toHaveBeenCalled();
  });

  it('parity #3 — Renomear sends a PATCH whose body has only the title, and the shell shows the new title', async () => {
    const user = userEvent.setup();
    await renderTaskRoute('kata', <AdminTaskContentPage />);

    await choose(user, d.actions.rename);
    const dialog = await screen.findByRole('dialog', { name: d.actions.renameHeading });
    const input = within(dialog).getByLabelText(d.detail.titleLabel);
    await user.clear(input);
    await user.type(input, '  Kata de abril ');
    mocks.client.adminTasks.getById.mockResolvedValue(task({ title: 'Kata de abril' }));
    await user.keyboard('{Enter}');

    await waitFor(() => expect(mocks.client.adminTasks.update).toHaveBeenCalledTimes(1));
    expect(mocks.client.adminTasks.update).toHaveBeenCalledWith('kata', { title: 'Kata de abril' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Kata de abril' })).toBeInTheDocument();
    expect(await screen.findByText(d.actions.taskRenamed)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // The open Conteúdo tab follows: its title field was not being edited.
    expect(screen.getByLabelText(d.detail.titleLabel)).toHaveValue('Kata de abril');
  });

  it('keeps a title being typed in Conteúdo when the task is renamed from the menu', async () => {
    const user = userEvent.setup();
    await renderTaskRoute('kata', <AdminTaskContentPage />);

    const field = await screen.findByLabelText(d.detail.titleLabel);
    await user.type(field, ' (rascunho)');
    await choose(user, d.actions.rename);
    const dialog = await screen.findByRole('dialog', { name: d.actions.renameHeading });
    const input = within(dialog).getByLabelText(d.detail.titleLabel);
    await user.clear(input);
    await user.type(input, 'Kata de abril');
    mocks.client.adminTasks.getById.mockResolvedValue(task({ title: 'Kata de abril' }));
    await user.click(within(dialog).getByRole('button', { name: d.actions.renameSave }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Kata de abril' })).toBeInTheDocument();
    expect(field).toHaveValue('Kata do mês (rascunho)');
  });

  it('refuses an empty title and closes on an unchanged one, both without a request', async () => {
    const user = userEvent.setup();
    await renderTaskRoute('kata', <AdminTaskContentPage />);

    await choose(user, d.actions.rename);
    let dialog = await screen.findByRole('dialog', { name: d.actions.renameHeading });
    await user.clear(within(dialog).getByLabelText(d.detail.titleLabel));
    await user.click(within(dialog).getByRole('button', { name: d.actions.renameSave }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(d.content.titleRequired);

    await user.click(within(dialog).getByRole('button', { name: d.confirm.cancelButton }));
    await choose(user, d.actions.rename);
    dialog = await screen.findByRole('dialog', { name: d.actions.renameHeading });
    await user.click(within(dialog).getByRole('button', { name: d.actions.renameSave }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mocks.client.adminTasks.update).not.toHaveBeenCalled();
  });

  it('keeps the dialog open with a message when the rename fails', async () => {
    const user = userEvent.setup();
    mocks.client.adminTasks.update.mockRejectedValue(new AdminTasksApiError('UPDATE_FAILED', 500));
    await renderTaskRoute('kata', <AdminTaskContentPage />);

    await choose(user, d.actions.rename);
    const dialog = await screen.findByRole('dialog', { name: d.actions.renameHeading });
    const input = within(dialog).getByLabelText(d.detail.titleLabel);
    await user.clear(input);
    await user.type(input, 'Outro{Enter}');

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(d.errors.failedRename);
    expect(screen.getByRole('heading', { level: 1, name: 'Kata do mês' })).toBeInTheDocument();
  });

  it('parity #14 — Arquivar asks, issues one DELETE on confirm, and the open Ajustes tab shows the task archived', async () => {
    const user = userEvent.setup();
    mocks.pathname = '/admin/tasks/kata/settings';
    await renderTaskRoute('kata', <AdminTaskSettingsPage />);

    await choose(user, d.actions.archive);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(d.confirm.archiveMessage('Kata do mês'))).toBeInTheDocument();
    expect(mocks.client.adminTasks.archive).not.toHaveBeenCalled();

    mocks.client.adminTasks.getById.mockResolvedValue(task({ status: 'archived' }));
    await user.click(within(dialog).getByRole('button', { name: confirmLabels.confirmButton }));

    await waitFor(() => expect(screen.getByTestId('task-settings-status')).toHaveTextContent(d.status.archived));
    expect(mocks.client.adminTasks.archive).toHaveBeenCalledTimes(1);
    expect(mocks.client.adminTasks.archive).toHaveBeenCalledWith('kata');
    expect(mocks.client.adminTasks.update).not.toHaveBeenCalled();
    expect(await screen.findByText(d.settings.archived)).toBeInTheDocument();
    // Neither place offers it again.
    expect(within(screen.getByTestId('task-settings')).queryByRole('button', { name: d.detail.archiveButton })).not.toBeInTheDocument();
    expect(within(await openMenu(user)).queryByRole('menuitem', { name: d.actions.archive })).not.toBeInTheDocument();
  });

  it('issues nothing when the archive question is declined', async () => {
    const user = userEvent.setup();
    await renderTaskRoute('kata', <AdminTaskContentPage />);

    await choose(user, d.actions.archive);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: confirmLabels.cancelButton }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mocks.client.adminTasks.archive).not.toHaveBeenCalled();
  });

  it('parity #15 — copies the task id to the clipboard and says so', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await renderTaskRoute('kata', <AdminTaskContentPage />);

    await choose(user, d.actions.copyId);

    expect(writeText).toHaveBeenCalledWith('kata');
    expect(await screen.findByText(d.settings.idCopied)).toBeInTheDocument();
  });

  it('says when the id could not be copied', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await renderTaskRoute('kata', <AdminTaskContentPage />);

    await choose(user, d.actions.copyId);

    expect(await screen.findByText(d.settings.idCopyFailed)).toBeInTheDocument();
  });
});
