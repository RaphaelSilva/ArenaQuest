/**
 * `/admin/tasks/{id}` — the *Conteúdo* tab: what it saves, the Escrever /
 * Visualizar toggle and the unsaved-changes question.
 */
import type { ReactNode } from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dictPt } from '@web/i18n/dict-pt';
import { AdminTasksApiError } from '@web/lib/admin-tasks-api';

const mocks = vi.hoisted(() => ({
  client: {
    adminTasks: { getById: vi.fn(), update: vi.fn() },
    adminTopics: { list: vi.fn() },
  },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/admin/tasks/kata',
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
import { KATA, renderTaskRoute, task } from './fixtures';

const d = dictPt.admin.tasks;

/** Whether a click got past the guard (a bubble-phase `document` listener saw it). */
let reached: ReturnType<typeof vi.fn>;
const onBubble = (e: Event) => {
  if ((e.target as Element).closest('a')) {
    reached();
    e.preventDefault(); // jsdom does not implement navigation
  }
};
const confirmSpy = vi.fn<(message?: string) => boolean>();
const originalConfirm = window.confirm;

async function openTab() {
  await renderTaskRoute('kata', <AdminTaskContentPage />);
  const title = await screen.findByLabelText(d.detail.titleLabel);
  return { title, description: screen.getByLabelText(d.detail.descriptionLabel) };
}

const saveButton = () => screen.getByRole('button', { name: d.content.save });
const pathLink = () =>
  within(screen.getByRole('navigation', { name: d.shell.pathLabel })).getByRole('link', { name: d.shell.pathRoot });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.client.adminTasks.getById.mockResolvedValue(KATA);
  mocks.client.adminTasks.update.mockResolvedValue(KATA);
  mocks.client.adminTopics.list.mockResolvedValue([]);
  reached = vi.fn();
  document.addEventListener('click', onBubble);
  confirmSpy.mockReset().mockReturnValue(false);
  window.confirm = confirmSpy;
});

afterEach(() => {
  document.removeEventListener('click', onBubble);
  window.confirm = originalConfirm;
});

describe('task Conteúdo tab', () => {
  it('seeds title and description from the task and starts clean', async () => {
    const { title, description } = await openTab();

    expect(title).toHaveValue('Kata do mês');
    expect(description).toHaveValue('# Olá');
    expect(screen.queryByText(d.content.unsaved)).not.toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it('parity #4 · parity #5 — saves with one PATCH whose body has exactly title and description', async () => {
    const user = userEvent.setup();
    const { title, description } = await openTab();

    await user.clear(title);
    await user.type(title, 'Kata de junho');
    await user.type(description, ' mundo');
    expect(screen.getByText(d.content.unsaved)).toBeInTheDocument();

    mocks.client.adminTasks.getById.mockResolvedValue(task({ title: 'Kata de junho', description: '# Olá mundo' }));
    await user.click(saveButton());

    await waitFor(() => expect(mocks.client.adminTasks.update).toHaveBeenCalledTimes(1));
    const [id, body] = mocks.client.adminTasks.update.mock.calls[0];
    expect(id).toBe('kata');
    // Never `status`: the status belongs to Ajustes.
    expect(body).toEqual({ title: 'Kata de junho', description: '# Olá mundo' });
    expect(Object.keys(body).sort()).toEqual(['description', 'title']);

    expect(await screen.findByText(d.content.saved)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(d.content.unsaved)).not.toBeInTheDocument());
    // The task is re-read once after the save, and the header follows it.
    expect(mocks.client.adminTasks.getById).toHaveBeenCalledTimes(2);
    expect(await screen.findByRole('heading', { level: 1, name: 'Kata de junho' })).toBeInTheDocument();
    expect(title).toHaveValue('Kata de junho');
  });

  it('keeps the typed text and shows the dictionary message when the save fails', async () => {
    const user = userEvent.setup();
    mocks.client.adminTasks.update.mockRejectedValue(new AdminTasksApiError('UPDATE_FAILED', 500));
    const { title } = await openTab();

    await user.type(title, '!');
    await user.click(saveButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(d.errors.failedSave);
    expect(screen.queryByText('UPDATE_FAILED')).not.toBeInTheDocument();
    expect(title).toHaveValue('Kata do mês!');
    expect(screen.getByText(d.content.unsaved)).toBeInTheDocument();
  });

  it('refuses an empty title without a request', async () => {
    const user = userEvent.setup();
    const { title } = await openTab();

    await user.clear(title);
    await user.type(title, '   ');
    await user.click(saveButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(d.content.titleRequired);
    expect(mocks.client.adminTasks.update).not.toHaveBeenCalled();
  });

  it('parity #5 — Visualizar renders the typed Markdown and Escrever returns to the same text', async () => {
    const user = userEvent.setup();
    const { description } = await openTab();

    await user.clear(description);
    await user.type(description, '## Postura\n\nTexto **forte**');
    await user.click(screen.getByRole('button', { name: d.content.preview }));

    const preview = screen.getByTestId('task-description-preview');
    expect(within(preview).getByRole('heading', { level: 2, name: 'Postura' })).toBeInTheDocument();
    expect(within(preview).getByText('forte').tagName).toBe('STRONG');
    expect(screen.queryByLabelText(d.detail.descriptionLabel)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: d.content.write }));
    expect(screen.getByLabelText(d.detail.descriptionLabel)).toHaveValue('## Postura\n\nTexto **forte**');
  });

  it('seeds the fields when the task is opened, not on a refresh: a re-read never wipes the text', async () => {
    const user = userEvent.setup();
    const { title, description } = await openTab();

    await user.type(description, ' rascunho');
    // The re-read after the save answers with a description changed elsewhere.
    mocks.client.adminTasks.getById.mockResolvedValue(task({ description: 'outro texto' }));
    await user.click(saveButton());

    await waitFor(() => expect(mocks.client.adminTasks.getById).toHaveBeenCalledTimes(2));
    await screen.findByText(d.content.saved);
    expect(description).toHaveValue('# Olá rascunho');
    expect(title).toHaveValue('Kata do mês');
  });

  it('asks before leaving through the path link; declining keeps the text', async () => {
    const user = userEvent.setup();
    const { description } = await openTab();
    await user.type(description, ' rascunho');

    fireEvent.click(pathLink());

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(confirmSpy).toHaveBeenCalledWith(d.content.leaveConfirm);
    expect(reached).not.toHaveBeenCalled();
    expect(description).toHaveValue('# Olá rascunho');
  });

  it('lets the navigation through when the question is accepted', async () => {
    const user = userEvent.setup();
    confirmSpy.mockReturnValue(true);
    const { description } = await openTab();
    await user.type(description, ' rascunho');

    fireEvent.click(pathLink());

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(reached).toHaveBeenCalledTimes(1);
  });

  it('never asks with a clean form', async () => {
    await openTab();

    fireEvent.click(pathLink());

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(reached).toHaveBeenCalledTimes(1);
  });
});
