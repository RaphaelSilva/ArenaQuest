/**
 * `/admin/topics/{id}` — *Trocar de tópico*: the shell's picker dialog. It
 * searches the loaded list by title or tag, each result is a link to that
 * topic's *Conteúdo*, the keyboard alone can choose, and leaving with unsaved
 * edits goes through the same question as any other link.
 */
import type { ReactNode } from 'react';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dictPt } from '@web/i18n/dict-pt';

const mocks = vi.hoisted(() => ({
  client: {
    adminTopics: { list: vi.fn(), update: vi.fn() },
    adminTags: { list: vi.fn() },
  },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/admin/topics/kyu9',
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

import AdminTopicContentPage from '@web/app/(protected)/admin/topics/[id]/page';
import { KYU9, NODES, renderTopicRoute, topic } from '@web/app/(protected)/admin/topics/[id]/__tests__/fixtures';

const d = dictPt.admin.topics;

const CHUDAN = topic('chudan', 'kyu8', 'Chūdan Tsuki', { order: 0 });
const OLD = topic('old', 'root2', 'Antigo', { order: 0, status: 'archived', archived: true });
const LIST = [...NODES, CHUDAN, OLD];

/** The links a click got through to (a bubble-phase `document` listener saw it). */
let reached: ReturnType<typeof vi.fn>;
const onBubble = (e: Event) => {
  const anchor = (e.target as Element).closest('a');
  if (anchor) {
    reached(anchor.getAttribute('href'));
    e.preventDefault(); // jsdom does not implement navigation
  }
};
const confirmSpy = vi.fn<(message?: string) => boolean>();
const originalConfirm = window.confirm;

async function openSwitcher(user: ReturnType<typeof userEvent.setup>) {
  await renderTopicRoute('kyu9', <AdminTopicContentPage />);
  const opener = await screen.findByRole('button', { name: d.switcher.open });
  await user.click(opener);
  const dialog = screen.getByRole('dialog', { name: d.switcher.heading });
  return { opener, dialog, search: within(dialog).getByRole('combobox', { name: d.switcher.searchLabel }) };
}

const options = (dialog: HTMLElement) =>
  within(dialog).queryAllByRole('option').map((o) => o.getAttribute('href'));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.client.adminTopics.list.mockResolvedValue(LIST);
  mocks.client.adminTopics.update.mockResolvedValue(KYU9);
  mocks.client.adminTags.list.mockResolvedValue([]);
  reached = vi.fn();
  document.addEventListener('click', onBubble);
  confirmSpy.mockReset().mockReturnValue(false);
  window.confirm = confirmSpy;
});

afterEach(() => {
  document.removeEventListener('click', onBubble);
  window.confirm = originalConfirm;
});

describe('Trocar de tópico', () => {
  it('opens a dialog with the focus in the search field and every other topic, in tree order', async () => {
    const user = userEvent.setup();
    const { dialog, search } = await openSwitcher(user);

    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(search).toHaveFocus();
    // The current topic (kyu9) is not offered; each result opens Conteúdo.
    expect(options(dialog)).toEqual([
      '/admin/topics/root',
      '/admin/topics/kata',
      '/admin/topics/kyu8',
      '/admin/topics/chudan',
      '/admin/topics/root2',
      '/admin/topics/old',
    ]);
    // Full screen under 640 px, results at least 44 px tall.
    expect(dialog.className).toContain('h-dvh');
    expect(dialog.className).toContain('sm:h-auto');
    for (const option of within(dialog).getAllByRole('option')) expect(option.className).toContain('min-h-11');
  });

  it('finds a topic by a partial, unaccented title and shows its path and status', async () => {
    const user = userEvent.setup();
    const { dialog, search } = await openSwitcher(user);

    await user.type(search, 'CHUDAN');

    const results = within(dialog).getAllByRole('option');
    expect(results).toHaveLength(1);
    expect(results[0]).toHaveTextContent('Chūdan Tsuki');
    expect(results[0]).toHaveTextContent('Programa / 8º Kyu');
    expect(results[0]).toHaveTextContent(d.detail.statusDraft);
  });

  it('finds topics by a tag name and marks an archived topic', async () => {
    mocks.client.adminTopics.list.mockResolvedValue(
      LIST.map((n) => (n.id === 'kyu8' ? { ...n, tags: [{ id: 'tag-2', name: 'Armas', slug: 'armas' }] } : n)),
    );
    const user = userEvent.setup();
    const { dialog, search } = await openSwitcher(user);

    await user.type(search, 'armas');
    expect(options(dialog)).toEqual(['/admin/topics/kyu8']);

    await user.clear(search);
    await user.type(search, 'antigo');
    const [archived] = within(dialog).getAllByRole('option');
    expect(archived).toHaveTextContent(d.detail.statusArchived);
    // A root shows that it has no path.
    await user.clear(search);
    await user.type(search, 'biblioteca');
    expect(within(dialog).getByRole('option')).toHaveTextContent(d.picker.rootPath);
  });

  it('shows the empty-result message, and the full list again once the field is cleared', async () => {
    const user = userEvent.setup();
    const { dialog, search } = await openSwitcher(user);

    await user.type(search, 'karate');
    expect(within(dialog).getByTestId('topic-picker-empty')).toHaveTextContent(d.picker.noMatches);
    expect(options(dialog)).toEqual([]);

    await user.clear(search);
    expect(within(dialog).queryByTestId('topic-picker-empty')).not.toBeInTheDocument();
    expect(options(dialog)).toHaveLength(6);
    // The search never asks the server: still the one list request of the shell.
    expect(mocks.client.adminTopics.list).toHaveBeenCalledTimes(1);
  });

  it('follows the chosen result to /admin/topics/{id} and closes', async () => {
    const user = userEvent.setup();
    const { dialog, search } = await openSwitcher(user);

    await user.type(search, 'kyu');
    await user.click(within(dialog).getByRole('option', { name: /^8º Kyu/ }));

    expect(reached).toHaveBeenCalledWith('/admin/topics/kyu8');
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('is usable with the keyboard alone: arrows move, Enter chooses, Escape closes and focus returns', async () => {
    const user = userEvent.setup();
    const { dialog, search, opener } = await openSwitcher(user);
    const active = () => document.getElementById(search.getAttribute('aria-activedescendant') ?? '');

    expect(active()).toHaveAttribute('href', '/admin/topics/root');
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(active()).toHaveAttribute('href', '/admin/topics/kyu8');
    expect(active()).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowUp}');
    expect(active()).toHaveAttribute('href', '/admin/topics/kata');
    // The ends hold.
    await user.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}');
    expect(active()).toHaveAttribute('href', '/admin/topics/root');
    expect(search).toHaveFocus();

    // Tab stays inside: the search field and Fechar, round and round.
    await user.tab();
    expect(within(dialog).getByRole('button', { name: d.picker.close })).toHaveFocus();
    await user.tab();
    expect(search).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    expect(reached).not.toHaveBeenCalled();

    await user.click(opener);
    await user.keyboard('kata{Enter}');
    expect(reached).toHaveBeenCalledWith('/admin/topics/kata');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('asks before leaving unsaved edits: declining stays, accepting goes', async () => {
    const user = userEvent.setup();
    await renderTopicRoute('kyu9', <AdminTopicContentPage />);
    fireEvent.change(await screen.findByLabelText(d.detail.titleLabel), { target: { value: '9º Kyu (novo)' } });

    await user.click(screen.getByRole('button', { name: d.switcher.open }));
    const dialog = screen.getByRole('dialog', { name: d.switcher.heading });

    await user.click(within(dialog).getByRole('option', { name: /^8º Kyu/ }));
    expect(confirmSpy).toHaveBeenCalledWith(d.content.leaveConfirm);
    expect(reached).not.toHaveBeenCalled();
    // Declined: the dialog and the edits are still there.
    expect(screen.getByRole('dialog', { name: d.switcher.heading })).toBeInTheDocument();
    expect(screen.getByLabelText(d.detail.titleLabel)).toHaveValue('9º Kyu (novo)');

    // Enter is a click on the active link, so the keyboard is asked too.
    await user.keyboard('{Enter}');
    expect(confirmSpy).toHaveBeenCalledTimes(2);
    expect(reached).not.toHaveBeenCalled();

    confirmSpy.mockReturnValue(true);
    await user.click(within(dialog).getByRole('option', { name: /^8º Kyu/ }));
    expect(reached).toHaveBeenCalledWith('/admin/topics/kyu8');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
