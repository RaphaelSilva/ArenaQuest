/**
 * `/admin/tasks` — what the start screen writes: *Nova tarefa* and the row
 * menu's *Renomear* and *Arquivar*. "parity #N" is the row of RFC 0030
 * *Capability parity*.
 */
import type { ReactNode } from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dictPt } from '@web/i18n/dict-pt';

const mocks = vi.hoisted(() => ({
  client: { adminTasks: { list: vi.fn(), create: vi.fn(), update: vi.fn(), archive: vi.fn() } },
  router: { replace: vi.fn(), push: vi.fn() },
}));

vi.mock('next/navigation', () => ({ useRouter: () => mocks.router }));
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

import { CHUDAN, KIHON, OLD, TASKS, chooseRowAction, openRowMenu, renderStart, rowTitles, task } from './setup-start';

const d = dictPt.admin.tasks;
const confirmLabels = dictPt.admin.topics.confirm;
const loaded = () => screen.findByTestId('tasks-start-list');

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  mocks.client.adminTasks.list.mockResolvedValue(TASKS);
  mocks.client.adminTasks.create.mockResolvedValue(task('new-id', 'Kata Heian Nidan'));
  mocks.client.adminTasks.update.mockResolvedValue(KIHON);
  mocks.client.adminTasks.archive.mockResolvedValue(undefined);
});

describe('admin tasks start screen — Nova tarefa', () => {
  it('parity #2 — asks for the title, creates the task with it and opens /admin/tasks/{newId}', async () => {
    const user = userEvent.setup();
    renderStart();
    await loaded();

    await user.click(screen.getByRole('button', { name: d.newButton }));
    const dialog = screen.getByRole('dialog', { name: d.start.createHeading });
    await user.type(within(dialog).getByRole('textbox', { name: d.detail.titleLabel }), '  Kata Heian Nidan ');
    await user.click(within(dialog).getByRole('button', { name: d.start.createSubmit }));

    await waitFor(() => expect(mocks.router.push).toHaveBeenCalledWith('/admin/tasks/new-id'));
    expect(mocks.client.adminTasks.create).toHaveBeenCalledTimes(1);
    expect(mocks.client.adminTasks.create).toHaveBeenCalledWith({ title: 'Kata Heian Nidan' });
  });

  it('refuses an empty title before any request', async () => {
    const user = userEvent.setup();
    renderStart();
    await loaded();

    await user.click(screen.getByRole('button', { name: d.newButton }));
    const dialog = screen.getByRole('dialog', { name: d.start.createHeading });
    await user.type(within(dialog).getByRole('textbox', { name: d.detail.titleLabel }), '   ');
    await user.click(within(dialog).getByRole('button', { name: d.start.createSubmit }));

    expect(within(dialog).getByRole('alert')).toHaveTextContent(d.content.titleRequired);
    expect(mocks.client.adminTasks.create).not.toHaveBeenCalled();
    expect(mocks.router.push).not.toHaveBeenCalled();
  });

  it('a refused create keeps the dialog open with a worded error and opens nothing', async () => {
    const user = userEvent.setup();
    mocks.client.adminTasks.create.mockRejectedValue(new Error('CREATE_FAILED'));
    renderStart();
    await loaded();

    await user.click(screen.getByRole('button', { name: d.newButton }));
    const dialog = screen.getByRole('dialog', { name: d.start.createHeading });
    await user.type(within(dialog).getByRole('textbox', { name: d.detail.titleLabel }), 'Kata');
    await user.click(within(dialog).getByRole('button', { name: d.start.createSubmit }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(d.errors.failedCreate);
    expect(mocks.router.push).not.toHaveBeenCalled();
  });
});

describe('admin tasks start screen — row menu', () => {
  it('parity #3 — Renomear sends a PATCH with only the title and reads the list once more', async () => {
    const user = userEvent.setup();
    renderStart();
    await loaded();
    mocks.client.adminTasks.list.mockResolvedValue([{ ...KIHON, title: 'Kihon novo' }, OLD, CHUDAN]);

    await chooseRowAction(user, KIHON.title, d.actions.rename);
    const dialog = screen.getByRole('dialog', { name: d.actions.renameHeading });
    const field = within(dialog).getByRole('textbox', { name: d.detail.titleLabel });
    await user.clear(field);
    await user.type(field, 'Kihon novo');
    await user.click(within(dialog).getByRole('button', { name: d.actions.renameSave }));

    await waitFor(() => expect(rowTitles()).toContain('Kihon novo'));
    expect(mocks.client.adminTasks.update).toHaveBeenCalledTimes(1);
    expect(mocks.client.adminTasks.update).toHaveBeenCalledWith(KIHON.id, { title: 'Kihon novo' });
    expect(mocks.client.adminTasks.list).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('parity #14 — Arquivar asks for confirmation, calls DELETE once and reads the list once more', async () => {
    const user = userEvent.setup();
    renderStart();
    await loaded();
    mocks.client.adminTasks.list.mockResolvedValue([{ ...KIHON, status: 'archived' }, OLD, CHUDAN]);

    await chooseRowAction(user, KIHON.title, d.actions.archive);
    expect(screen.getByText(d.confirm.archiveMessage(KIHON.title))).toBeInTheDocument();
    expect(mocks.client.adminTasks.archive).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: confirmLabels.confirmButton }));

    await waitFor(() => expect(rowTitles()).toEqual([CHUDAN.title, KIHON.title, OLD.title]));
    expect(mocks.client.adminTasks.archive).toHaveBeenCalledTimes(1);
    expect(mocks.client.adminTasks.archive).toHaveBeenCalledWith(KIHON.id);
    expect(mocks.client.adminTasks.list).toHaveBeenCalledTimes(2);
  });

  it('cancelling the confirmation archives nothing', async () => {
    const user = userEvent.setup();
    renderStart();
    await loaded();

    await chooseRowAction(user, CHUDAN.title, d.actions.archive);
    await user.click(screen.getByRole('button', { name: confirmLabels.cancelButton }));

    expect(mocks.client.adminTasks.archive).not.toHaveBeenCalled();
    expect(mocks.client.adminTasks.list).toHaveBeenCalledTimes(1);
  });

  it('an archived row is offered Renomear but not Arquivar', async () => {
    const user = userEvent.setup();
    renderStart();
    await loaded();

    const menu = await openRowMenu(user, OLD.title);

    expect(within(menu).getByRole('menuitem', { name: d.actions.rename })).toBeInTheDocument();
    expect(within(menu).queryByRole('menuitem', { name: d.actions.archive })).toBeNull();
  });
});
