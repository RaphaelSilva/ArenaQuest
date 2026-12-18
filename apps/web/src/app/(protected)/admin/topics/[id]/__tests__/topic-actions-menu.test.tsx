/**
 * The shell's topic actions menu: *Renomear* (a `PATCH` of the title alone),
 * *Novo subtópico*, *Mover para…* (its dialog is covered in
 * `subtopics/__tests__/topic-move.test.tsx`), *Arquivar* (asks, then one
 * `DELETE`) and *Copiar ID* —
 * and what the tab underneath does when the topic changes from the menu.
 */
import type { ReactNode } from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dictPt } from '@web/i18n/dict-pt';

const mocks = vi.hoisted(() => ({
  client: {
    adminTopics: { list: vi.fn(), update: vi.fn(), create: vi.fn(), archive: vi.fn() },
    adminTags: { list: vi.fn() },
  },
  pathname: '/admin/topics/kyu8',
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

import AdminTopicContentPage from '../page';
import AdminTopicSettingsPage from '../settings/page';
import AdminTopicSubtopicsPage from '../subtopics/page';
import { KYU8, NODES, renderTopicRoute, topic } from './fixtures';

const d = dictPt.admin.topics;
const withKyu8 = (overrides: Partial<typeof KYU8>) => NODES.map((n) => (n.id === 'kyu8' ? { ...KYU8, ...overrides } : n));

async function openMenu(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: d.actions.menuLabel }));
  return screen.getByRole('menu', { name: d.actions.menuLabel });
}
const choose = async (user: ReturnType<typeof userEvent.setup>, label: string) =>
  user.click(within(await openMenu(user)).getByRole('menuitem', { name: label }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.pathname = '/admin/topics/kyu8';
  mocks.client.adminTopics.list.mockResolvedValue(NODES);
  mocks.client.adminTopics.update.mockResolvedValue(KYU8);
  mocks.client.adminTopics.create.mockResolvedValue(KYU8);
  mocks.client.adminTopics.archive.mockResolvedValue(undefined);
  mocks.client.adminTags.list.mockResolvedValue([]);
});

describe('topic actions menu', () => {
  it('lists Renomear, Novo subtópico, Mover para…, Arquivar and Copiar ID', async () => {
    const user = userEvent.setup();
    await renderTopicRoute('kyu8', <AdminTopicContentPage />);

    const menu = await openMenu(user);
    expect(within(menu).getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      d.actions.rename, d.actions.newSubtopic, d.actions.move, d.actions.archive, d.actions.copyId,
    ]);
  });

  it('offers neither Arquivar nor Mover para… on an archived topic', async () => {
    const user = userEvent.setup();
    mocks.client.adminTopics.list.mockResolvedValue(withKyu8({ status: 'archived', archived: true }));
    await renderTopicRoute('kyu8', <AdminTopicContentPage />);

    const menu = await openMenu(user);
    expect(within(menu).queryByRole('menuitem', { name: d.actions.archive })).toBeNull();
    expect(within(menu).queryByRole('menuitem', { name: d.actions.move })).toBeNull();
    expect(within(menu).getAllByRole('menuitem')).toHaveLength(3);
  });

  it('parity #4 — renames with a PATCH of the title alone; the shell and an untouched Conteúdo title follow', async () => {
    const user = userEvent.setup();
    await renderTopicRoute('kyu8', <AdminTopicContentPage />);
    const titleField = await screen.findByLabelText(d.detail.titleLabel);

    await choose(user, d.actions.rename);
    const dialog = screen.getByRole('dialog', { name: d.actions.renameHeading });
    const field = within(dialog).getByLabelText(d.form.titleLabel);
    await user.clear(field);
    await user.type(field, 'Oitavo Kyu');
    mocks.client.adminTopics.list.mockResolvedValue(withKyu8({ title: 'Oitavo Kyu' }));
    await user.keyboard('{Enter}');

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(mocks.client.adminTopics.update).toHaveBeenCalledTimes(1);
    expect(mocks.client.adminTopics.update).toHaveBeenCalledWith('kyu8', { title: 'Oitavo Kyu' });
    expect(screen.getByRole('heading', { level: 1, name: 'Oitavo Kyu' })).toBeInTheDocument();
    // A later save from Conteúdo cannot send the old title back, and nothing is unsaved.
    expect(titleField).toHaveValue('Oitavo Kyu');
    expect(screen.getByRole('button', { name: d.content.save })).toBeDisabled();
  });

  it('keeps a title being typed in Conteúdo when the topic is renamed from the menu', async () => {
    const user = userEvent.setup();
    await renderTopicRoute('kyu8', <AdminTopicContentPage />);
    const titleField = await screen.findByLabelText(d.detail.titleLabel);
    await user.type(titleField, ' (rascunho)');

    await choose(user, d.actions.rename);
    const field = within(screen.getByRole('dialog')).getByLabelText(d.form.titleLabel);
    await user.clear(field);
    await user.type(field, 'Oitavo Kyu');
    mocks.client.adminTopics.list.mockResolvedValue(withKyu8({ title: 'Oitavo Kyu' }));
    await user.keyboard('{Enter}');

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(titleField).toHaveValue('8º Kyu (rascunho)');
    expect(screen.getByRole('button', { name: d.content.save })).toBeEnabled();
  });

  it('parity #3 — creates a subtopic of this topic, which appears last on Subtópicos', async () => {
    const user = userEvent.setup();
    mocks.pathname = '/admin/topics/root/subtopics';
    await renderTopicRoute('root', <AdminTopicSubtopicsPage />);

    await choose(user, d.actions.newSubtopic);
    const dialog = screen.getByRole('dialog', { name: d.form.addChildTitle });
    await user.type(within(dialog).getByLabelText(d.form.titleLabel), '7º Kyu');
    mocks.client.adminTopics.list.mockResolvedValue([...NODES, topic('kyu7', 'root', '7º Kyu', { order: 2 })]);
    await user.click(within(dialog).getByRole('button', { name: d.form.createButton }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(mocks.client.adminTopics.create).toHaveBeenCalledTimes(1);
    expect(mocks.client.adminTopics.create).toHaveBeenCalledWith({ title: '7º Kyu', parentId: 'root' });
    const rows = screen.getAllByTestId('subtopic-row');
    expect(within(rows[rows.length - 1]).getByRole('link', { name: /^7º Kyu/ })).toBeInTheDocument();
  });

  it('parity #9 — asks with the descendants warning and calls nothing on cancel', async () => {
    const user = userEvent.setup();
    await renderTopicRoute('kyu8', <AdminTopicContentPage />);

    await choose(user, d.actions.archive);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(d.confirm.archiveMessage('8º Kyu'));
    await user.click(within(dialog).getByRole('button', { name: d.confirm.cancelButton }));

    expect(mocks.client.adminTopics.archive).not.toHaveBeenCalled();
  });

  it('parity #9 — archives once on confirm and stays on the topic; Ajustes locks its status', async () => {
    const user = userEvent.setup();
    mocks.pathname = '/admin/topics/kyu8/settings';
    await renderTopicRoute('kyu8', <AdminTopicSettingsPage />);
    const status = (await screen.findByRole('combobox', { name: d.detail.statusLabel })) as HTMLSelectElement;

    await choose(user, d.actions.archive);
    mocks.client.adminTopics.list.mockResolvedValue(withKyu8({ status: 'archived', archived: true }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: d.confirm.confirmButton }));

    expect(await screen.findByText(d.toast.topicArchived)).toBeInTheDocument();
    expect(mocks.client.adminTopics.archive).toHaveBeenCalledTimes(1);
    expect(mocks.client.adminTopics.archive).toHaveBeenCalledWith('kyu8');
    expect(screen.getByRole('heading', { level: 1, name: '8º Kyu' })).toBeInTheDocument();
    expect(status).toBeDisabled();
    expect(status).toHaveValue('archived');
    expect(screen.getByText(d.settings.archivedNotice)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: d.content.save })).toBeDisabled();
  });

  it('parity #16 — copies the topic id to the clipboard and says so', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await renderTopicRoute('kyu8', <AdminTopicContentPage />);

    await choose(user, d.actions.copyId);

    expect(writeText).toHaveBeenCalledWith('kyu8');
    expect(await screen.findByText(d.settings.idCopied)).toBeInTheDocument();
  });

  it('says when the id could not be copied', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await renderTopicRoute('kyu8', <AdminTopicContentPage />);

    await choose(user, d.actions.copyId);

    expect(await screen.findByText(d.settings.idCopyFailed)).toBeInTheDocument();
  });
});
