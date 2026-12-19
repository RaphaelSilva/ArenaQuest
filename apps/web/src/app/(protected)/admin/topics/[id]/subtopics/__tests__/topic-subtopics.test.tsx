/**
 * `/admin/topics/{id}/subtopics` — the *Subtópicos* tab: the children in
 * order with position, title, subtopic count and status; archived ones in a
 * group after the live ones; the empty state; *Novo subtópico*; and the row
 * menu's *Renomear* (a `PATCH` of the title alone) and *Arquivar* (asks, then
 * one `DELETE`). Moving and reordering are in `topic-move.test.tsx` and
 * `topic-reorder.test.tsx`.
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
    adminMedia: { list: vi.fn() },
  },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/admin/topics/root/subtopics',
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

import { KYU8, KYU9, KYU9_CHILD, NODES, OTHER_ROOT, PROGRAMA, renderTopicRoute, topic } from '../../__tests__/fixtures';
import AdminTopicSubtopicsPage from '../page';

const d = dictPt.admin.topics;

/** Programa's children: 9º Kyu (one child), 8º Kyu (none) and an archived one that sorts first. */
const OLD = topic('old', 'root', 'Antigo', { order: -1, status: 'archived', archived: true });
const WITH_ARCHIVED = [...NODES, OLD];

const rows = () => screen.getAllByTestId('subtopic-row');
const rowOf = (title: string) => rows().find((row) => within(row).queryByRole('link', { name: new RegExp(`^${title}`) }))!;

async function openTab(id = 'root') {
  await renderTopicRoute(id, <AdminTopicSubtopicsPage />);
  return screen.findByTestId('topic-subtopics');
}

async function openRowMenu(user: ReturnType<typeof userEvent.setup>, title: string) {
  await user.click(within(rowOf(title)).getByRole('button', { name: d.actions.rowMenuLabel(title) }));
  return screen.getByRole('menu');
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.client.adminTopics.list.mockResolvedValue(WITH_ARCHIVED);
  mocks.client.adminTopics.update.mockResolvedValue(KYU8);
  mocks.client.adminTopics.create.mockResolvedValue(KYU8);
  mocks.client.adminTopics.archive.mockResolvedValue(undefined);
  mocks.client.adminTags.list.mockResolvedValue([]);
});

describe('Subtópicos tab', () => {
  it('opens on its tab without any request beyond the shell list', async () => {
    await openTab();

    const tabs = screen.getByRole('navigation', { name: d.tabs.navLabel });
    expect(within(tabs).getByRole('link', { name: d.tabs.subtopics })).toHaveAttribute('aria-current', 'page');
    expect(mocks.client.adminTopics.list).toHaveBeenCalledTimes(1);
    expect(mocks.client.adminMedia.list).not.toHaveBeenCalled();
  });

  it('parity #1 — lists the children in order with position, title, subtopic count and status', async () => {
    const tab = await openTab();

    expect(within(tab).getByRole('heading', { name: d.subtopics.heading(3) })).toBeInTheDocument();
    const live = within(tab).getByRole('list', { name: d.tabs.subtopics });
    const [first, second] = within(live).getAllByTestId('subtopic-row');

    expect(within(first).getByLabelText(d.subtopics.position(1))).toHaveTextContent('1');
    const firstLink = within(first).getByRole('link', { name: /^9º Kyu/ });
    expect(firstLink).toHaveAttribute('href', '/admin/topics/kyu9');
    expect(firstLink).toHaveTextContent(d.subtopics.count(1));
    expect(within(first).getByText(d.detail.statusPublished)).toBeInTheDocument();
    // *Abrir* is the explicit control beside the title.
    expect(within(first).getByRole('link', { name: d.openTopicPageLabel('9º Kyu') })).toHaveAttribute('href', '/admin/topics/kyu9');

    expect(within(second).getByLabelText(d.subtopics.position(2))).toBeInTheDocument();
    expect(within(second).getByRole('link', { name: /^8º Kyu/ })).toHaveTextContent(d.subtopics.count(0));
    expect(within(second).getByText(d.detail.statusDraft)).toBeInTheDocument();
  });

  it('parity #23 — puts archived children, dimmed and still openable, in a group after the live ones', async () => {
    const tab = await openTab();

    expect(rows().map((row) => within(row).getAllByRole('link')[0].getAttribute('href'))).toEqual([
      '/admin/topics/kyu9',
      '/admin/topics/kyu8',
      '/admin/topics/old',
    ]);
    const group = within(tab).getByRole('list', { name: d.subtopics.archivedGroup });
    const archived = within(group).getByTestId('subtopic-row');
    expect(within(archived).getByRole('link', { name: /^Antigo/ })).toHaveAttribute('href', '/admin/topics/old');
    expect(archived.querySelector('.opacity-50')).not.toBeNull();
    expect(rowOf('8º Kyu').querySelector('.opacity-50')).toBeNull();
  });

  it('offers rename, the three moves and Arquivar on a live row, and only Renomear on an archived one', async () => {
    const user = userEvent.setup();
    await openTab();

    let menu = await openRowMenu(user, '8º Kyu');
    expect(within(menu).getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      d.actions.rename, d.actions.move, d.actions.moveUp, d.actions.moveDown, d.actions.archive,
    ]);
    await user.keyboard('{Escape}');

    menu = await openRowMenu(user, 'Antigo');
    expect(within(menu).getAllByRole('menuitem').map((el) => el.textContent)).toEqual([d.actions.rename]);
  });

  it('shows the empty state and Novo subtópico for a topic with no children', async () => {
    const tab = await openTab('kyu8');

    expect(within(tab).getByTestId('subtopics-empty')).toHaveTextContent(d.subtopics.empty);
    expect(within(tab).queryByTestId('subtopic-row')).toBeNull();
    expect(within(tab).getByRole('button', { name: d.actions.newSubtopic })).toBeInTheDocument();
  });

  it('parity #3 — creates a child of this topic with Novo subtópico, which appears last among the live ones', async () => {
    const user = userEvent.setup();
    const tab = await openTab();

    await user.click(within(tab).getByRole('button', { name: d.actions.newSubtopic }));
    const dialog = screen.getByRole('dialog', { name: d.form.addChildTitle });
    await user.type(within(dialog).getByLabelText(d.form.titleLabel), '7º Kyu');
    mocks.client.adminTopics.list.mockResolvedValue([...WITH_ARCHIVED, topic('kyu7', 'root', '7º Kyu', { order: 2 })]);
    await user.click(within(dialog).getByRole('button', { name: d.form.createButton }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(mocks.client.adminTopics.create).toHaveBeenCalledTimes(1);
    expect(mocks.client.adminTopics.create).toHaveBeenCalledWith({ title: '7º Kyu', parentId: 'root' });
    const live = within(tab).getByRole('list', { name: d.tabs.subtopics });
    const liveRows = within(live).getAllByTestId('subtopic-row');
    expect(liveRows).toHaveLength(3);
    expect(within(liveRows[2]).getByRole('link', { name: /^7º Kyu/ })).toBeInTheDocument();
    expect(screen.getByText(d.toast.topicCreated)).toBeInTheDocument();
  });

  it('parity #4 — renames from the row menu with a PATCH whose body has only the title', async () => {
    const user = userEvent.setup();
    await openTab();

    const menu = await openRowMenu(user, '8º Kyu');
    await user.click(within(menu).getByRole('menuitem', { name: d.actions.rename }));
    const dialog = screen.getByRole('dialog', { name: d.actions.renameHeading });
    const field = within(dialog).getByLabelText(d.form.titleLabel);
    expect(field).toHaveValue('8º Kyu');
    await user.clear(field);
    await user.type(field, '  Oitavo Kyu ');
    mocks.client.adminTopics.list.mockResolvedValue(
      WITH_ARCHIVED.map((n) => (n.id === 'kyu8' ? { ...KYU8, title: 'Oitavo Kyu' } : n)),
    );
    await user.click(within(dialog).getByRole('button', { name: d.actions.renameSave }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(mocks.client.adminTopics.update).toHaveBeenCalledTimes(1);
    expect(mocks.client.adminTopics.update).toHaveBeenCalledWith('kyu8', { title: 'Oitavo Kyu' });
    expect(rowOf('Oitavo Kyu')).toBeDefined();
    expect(screen.getByText(d.actions.topicRenamed)).toBeInTheDocument();
  });

  it('refuses an empty title and sends nothing for an unchanged one', async () => {
    const user = userEvent.setup();
    await openTab();

    let menu = await openRowMenu(user, '8º Kyu');
    await user.click(within(menu).getByRole('menuitem', { name: d.actions.rename }));
    let dialog = screen.getByRole('dialog', { name: d.actions.renameHeading });
    await user.clear(within(dialog).getByLabelText(d.form.titleLabel));
    await user.click(within(dialog).getByRole('button', { name: d.actions.renameSave }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(d.form.titleRequired);
    await user.click(within(dialog).getByRole('button', { name: d.form.cancelButton }));

    menu = await openRowMenu(user, '8º Kyu');
    await user.click(within(menu).getByRole('menuitem', { name: d.actions.rename }));
    dialog = screen.getByRole('dialog', { name: d.actions.renameHeading });
    await user.click(within(dialog).getByRole('button', { name: d.actions.renameSave }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mocks.client.adminTopics.update).not.toHaveBeenCalled();
  });

  it('keeps the rename dialog open with the API message when the PATCH fails', async () => {
    const user = userEvent.setup();
    mocks.client.adminTopics.update.mockRejectedValue(new Error('Título em uso'));
    await openTab();

    const menu = await openRowMenu(user, '8º Kyu');
    await user.click(within(menu).getByRole('menuitem', { name: d.actions.rename }));
    const dialog = screen.getByRole('dialog', { name: d.actions.renameHeading });
    await user.type(within(dialog).getByLabelText(d.form.titleLabel), ' B');
    await user.click(within(dialog).getByRole('button', { name: d.actions.renameSave }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Título em uso');
    expect(within(dialog).getByLabelText(d.form.titleLabel)).toHaveValue('8º Kyu B');
  });

  it('parity #9 — asks with the descendants warning before archiving, and calls nothing on cancel', async () => {
    const user = userEvent.setup();
    await openTab();

    const menu = await openRowMenu(user, '9º Kyu');
    await user.click(within(menu).getByRole('menuitem', { name: d.actions.archive }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(d.confirm.archiveMessage('9º Kyu'));
    await user.click(within(dialog).getByRole('button', { name: d.confirm.cancelButton }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mocks.client.adminTopics.archive).not.toHaveBeenCalled();
  });

  it('parity #9 — archives once on confirm; the row moves to the archived group', async () => {
    const user = userEvent.setup();
    const tab = await openTab();

    const menu = await openRowMenu(user, '9º Kyu');
    await user.click(within(menu).getByRole('menuitem', { name: d.actions.archive }));
    mocks.client.adminTopics.list.mockResolvedValue([
      PROGRAMA, OTHER_ROOT, KYU8, OLD,
      { ...KYU9, status: 'archived' as const, archived: true },
      { ...KYU9_CHILD, status: 'archived' as const, archived: true },
    ]);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: d.confirm.confirmButton }));

    expect(await screen.findByText(d.toast.topicArchived)).toBeInTheDocument();
    expect(mocks.client.adminTopics.archive).toHaveBeenCalledTimes(1);
    expect(mocks.client.adminTopics.archive).toHaveBeenCalledWith('kyu9');
    const group = within(tab).getByRole('list', { name: d.subtopics.archivedGroup });
    expect(within(group).getByRole('link', { name: /^9º Kyu/ })).toBeInTheDocument();
    expect(within(within(tab).getByRole('list', { name: d.tabs.subtopics })).getAllByTestId('subtopic-row')).toHaveLength(1);
  });
});
