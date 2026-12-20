/**
 * `/admin/tasks/{id}/settings` — the *Ajustes* tab: the status with the one
 * transition the API accepts from it, the publish refusal, the task id and
 * *Arquivar*. "parity #N" is the row of RFC 0030 *Capability parity*.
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
  role: 'admin',
  pathname: '/admin/tasks/kata/settings',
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
  // Role-aware: a control gated on `admin` alone would vanish for a content creator.
  useHasRole: (...roles: string[]) => roles.includes(mocks.role),
}));
vi.mock('@web/context/auth-context', async () => {
  const actual = await vi.importActual('@web/context/auth-context');
  return { ...actual, useApiClient: () => mocks.client };
});

import AdminTaskSettingsPage from '../page';
import { renderTaskRoute, task } from '../../__tests__/fixtures';

const d = dictPt.admin.tasks;

async function openTab(overrides: Parameters<typeof task>[0] = {}) {
  mocks.client.adminTasks.getById.mockResolvedValue(task(overrides));
  await renderTaskRoute('kata', <AdminTaskSettingsPage />);
  return screen.findByTestId('task-settings');
}

const publishButton = () => screen.queryByRole('button', { name: d.detail.publishButton });
const toDraftButton = () => screen.queryByRole('button', { name: d.detail.moveToDraftButton });
const shownStatus = () => screen.getByTestId('task-settings-status');
/** The tab's own *Arquivar* button (the actions menu holds a menu item, not a button, of that name). */
const archiveButton = (tab: HTMLElement) => within(tab).queryByRole('button', { name: d.detail.archiveButton });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.role = 'admin';
  mocks.pathname = '/admin/tasks/kata/settings';
  mocks.client.adminTasks.update.mockResolvedValue(task());
  mocks.client.adminTasks.archive.mockResolvedValue(undefined);
  mocks.client.adminTopics.list.mockResolvedValue([]);
});

describe('task settings tab — route and sections', () => {
  it('opens at /admin/tasks/{id}/settings after a reload, with Ajustes last in the tab bar and active', async () => {
    await openTab();

    const tabs = screen.getByRole('navigation', { name: d.tabs.navLabel });
    const links = within(tabs).getAllByRole('link');
    const last = links[links.length - 1];
    expect(last).toHaveTextContent(d.tabs.settings);
    expect(last).toHaveAttribute('href', '/admin/tasks/kata/settings');
    expect(last).toHaveAttribute('aria-current', 'page');
    expect(mocks.client.adminTasks.getById).toHaveBeenCalledTimes(1);
  });

  it('is a list of headed sections — Status, ID da tarefa, Arquivar — with no save bar', async () => {
    const tab = await openTab({ status: 'draft' });

    expect(within(tab).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      d.detail.statusTitle, d.settings.idHeading, d.settings.archiveHeading,
    ]);
    expect(screen.queryByRole('button', { name: d.content.save })).not.toBeInTheDocument();
  });
});

describe('task settings tab — status', () => {
  it('parity #12 — a draft offers Publicar and no Mover para rascunho', async () => {
    await openTab({ status: 'draft' });

    expect(shownStatus()).toHaveTextContent(d.status.draft);
    expect(publishButton()).toBeInTheDocument();
    expect(publishButton()!.className).toContain('min-h-11');
    expect(toDraftButton()).not.toBeInTheDocument();
  });

  it('parity #13 — a published task offers neither and explains the path through archived', async () => {
    const tab = await openTab({ status: 'published' });

    expect(shownStatus()).toHaveTextContent(d.status.published);
    expect(publishButton()).not.toBeInTheDocument();
    expect(toDraftButton()).not.toBeInTheDocument();
    expect(within(tab).getByText(d.settings.statusHelp)).toBeInTheDocument();
  });

  it('parity #13 — an archived task offers Mover para rascunho, saved at once as PATCH { status: draft }', async () => {
    const user = userEvent.setup();
    await openTab({ status: 'archived' });
    expect(publishButton()).not.toBeInTheDocument();

    mocks.client.adminTasks.getById.mockResolvedValue(task({ status: 'draft' }));
    await user.click(toDraftButton()!);

    await waitFor(() => expect(mocks.client.adminTasks.update).toHaveBeenCalledWith('kata', { status: 'draft' }));
    expect(mocks.client.adminTasks.update).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(shownStatus()).toHaveTextContent(d.status.draft));
    expect(await screen.findByText(d.settings.movedToDraft)).toBeInTheDocument();
    // The shell stayed on the task and now offers the draft's transition.
    expect(publishButton()).toBeInTheDocument();
    expect(toDraftButton()).not.toBeInTheDocument();
  });

  it.each(['admin', 'content_creator'])(
    'parity #12 — Publicar sends PATCH with status: published as %s, and the shell shows the new status',
    async (role) => {
      mocks.role = role;
      const user = userEvent.setup();
      await openTab({ status: 'draft' });

      mocks.client.adminTasks.getById.mockResolvedValue(task({ status: 'published' }));
      await user.click(publishButton()!);

      await waitFor(() => expect(mocks.client.adminTasks.update).toHaveBeenCalledWith('kata', { status: 'published' }));
      expect(mocks.client.adminTasks.update).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(shownStatus()).toHaveTextContent(d.status.published));
      expect(mocks.client.adminTasks.getById).toHaveBeenCalledTimes(2);
      expect(await screen.findByText(d.settings.published)).toBeInTheDocument();
      expect(publishButton()).not.toBeInTheDocument();
    },
  );

  it('parity #12 — a 409 TASK_NOT_PUBLISHABLE lists every returned reason inline and the status stays Rascunho', async () => {
    const user = userEvent.setup();
    await openTab({ status: 'draft' });
    mocks.client.adminTasks.update.mockRejectedValue(
      new AdminTasksApiError('TASK_NOT_PUBLISHABLE', 409, {
        error: 'TASK_NOT_PUBLISHABLE',
        reasons: ['NO_STAGES', 'LINKED_TOPIC_NOT_PUBLISHED', 'SOMETHING_NEW'],
      }),
    );

    await user.click(publishButton()!);

    const refusal = await screen.findByTestId('task-publish-reasons');
    expect(refusal).toHaveAttribute('role', 'alert');
    expect(within(refusal).getByText(d.cannotPublish.title)).toBeInTheDocument();
    expect(within(refusal).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      d.cannotPublish.noStages,
      d.cannotPublish.linkedTopicNotPublished,
      // An unknown reason is shown as received.
      'SOMETHING_NEW',
    ]);
    expect(shownStatus()).toHaveTextContent(d.status.draft);
    expect(publishButton()).toBeEnabled();
    expect(screen.queryByText(d.settings.published)).not.toBeInTheDocument();
  });

  it('clears the reasons on the next attempt', async () => {
    const user = userEvent.setup();
    await openTab({ status: 'draft' });
    mocks.client.adminTasks.update.mockRejectedValueOnce(
      new AdminTasksApiError('TASK_NOT_PUBLISHABLE', 409, { reasons: ['NO_STAGES'] }),
    );
    await user.click(publishButton()!);
    await screen.findByTestId('task-publish-reasons');

    mocks.client.adminTasks.getById.mockResolvedValue(task({ status: 'published' }));
    await user.click(publishButton()!);

    await waitFor(() => expect(shownStatus()).toHaveTextContent(d.status.published));
    expect(screen.queryByTestId('task-publish-reasons')).not.toBeInTheDocument();
  });

  it.each([
    ['INVALID_TRANSITION', d.errors.invalidTransition],
    ['UPDATE_FAILED', d.errors.failedStatus],
  ])('shows its own message for %s, never the raw code', async (code, message) => {
    const user = userEvent.setup();
    await openTab({ status: 'draft' });
    mocks.client.adminTasks.update.mockRejectedValue(new AdminTasksApiError(code, 409));

    await user.click(publishButton()!);

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByText(code)).not.toBeInTheDocument();
    expect(shownStatus()).toHaveTextContent(d.status.draft);
  });
});

describe('task settings tab — id', () => {
  it('parity #15 — shows the task id and copies it to the clipboard, saying so', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const tab = await openTab();

    expect(screen.getByTestId('task-id-value')).toHaveTextContent('kata');
    const copy = within(tab).getByRole('button', { name: d.settings.copyId });
    expect(copy.className).toContain('min-h-11');
    await user.click(copy);

    expect(writeText).toHaveBeenCalledWith('kata');
    expect(await within(tab).findByText(d.settings.idCopied)).toBeInTheDocument();
  });

  it('says when the id could not be copied', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const tab = await openTab();

    await user.click(within(tab).getByRole('button', { name: d.settings.copyId }));

    expect(await within(tab).findByText(d.settings.idCopyFailed)).toBeInTheDocument();
  });
});

describe('task settings tab — archive', () => {
  it('parity #14 — asks with today\'s text, issues one DELETE on confirm and the task then shows as archived', async () => {
    const user = userEvent.setup();
    const tab = await openTab({ status: 'published' });

    await user.click(archiveButton(tab)!);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(d.confirm.archiveMessage('Kata do mês'))).toBeInTheDocument();
    expect(mocks.client.adminTasks.archive).not.toHaveBeenCalled();

    mocks.client.adminTasks.getById.mockResolvedValue(task({ status: 'archived' }));
    await user.click(within(dialog).getByRole('button', { name: dictPt.admin.topics.confirm.confirmButton }));

    await waitFor(() => expect(shownStatus()).toHaveTextContent(d.status.archived));
    expect(mocks.client.adminTasks.archive).toHaveBeenCalledTimes(1);
    expect(mocks.client.adminTasks.archive).toHaveBeenCalledWith('kata');
    expect(mocks.client.adminTasks.update).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // Still on the task: the archived notice replaces the button, and the way back is offered.
    expect(within(tab).getByText(d.settings.archivedNotice)).toBeInTheDocument();
    expect(archiveButton(tab)).not.toBeInTheDocument();
    expect(toDraftButton()).toBeInTheDocument();
  });

  it('issues nothing when the question is declined', async () => {
    const user = userEvent.setup();
    const tab = await openTab({ status: 'draft' });

    await user.click(archiveButton(tab)!);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: dictPt.admin.topics.confirm.cancelButton }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mocks.client.adminTasks.archive).not.toHaveBeenCalled();
    expect(archiveButton(tab)).toBeInTheDocument();
  });

  it('parity #14 — an archived task is not offered Arquivar', async () => {
    const tab = await openTab({ status: 'archived' });

    expect(archiveButton(tab)).not.toBeInTheDocument();
    expect(within(tab).getByText(d.settings.archivedNotice)).toBeInTheDocument();
  });

  it('says when the archive failed and keeps the task as it was', async () => {
    const user = userEvent.setup();
    const tab = await openTab({ status: 'draft' });
    mocks.client.adminTasks.archive.mockRejectedValue(new AdminTasksApiError('ARCHIVE_FAILED', 500));

    await user.click(archiveButton(tab)!);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: dictPt.admin.topics.confirm.confirmButton }));

    expect(await screen.findByText(d.errors.failedArchive)).toBeInTheDocument();
    expect(shownStatus()).toHaveTextContent(d.status.draft);
    expect(archiveButton(tab)).toBeInTheDocument();
  });
});
