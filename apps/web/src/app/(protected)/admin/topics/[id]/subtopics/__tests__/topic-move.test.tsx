/**
 * *Mover para…* (RFC 0029 §6): the destination list (root, live topics, the
 * topic and its descendants disabled, the current parent labelled, archived
 * ones absent), the position step, the payload of the one move request, the
 * no-op guard, the cycle message, and the dialog's keyboard behaviour — from
 * a subtopic row's menu and from the shell's menu.
 */
import type { ReactNode } from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dictPt } from '@web/i18n/dict-pt';

const mocks = vi.hoisted(() => ({
  client: {
    adminTopics: { list: vi.fn(), update: vi.fn(), create: vi.fn(), archive: vi.fn(), move: vi.fn() },
    adminTags: { list: vi.fn() },
    adminMedia: { list: vi.fn() },
  },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/admin/topics/p/subtopics',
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

import AdminTopicSubtopicsPage from '../page';
import { B, MOVE_NODES, withOrder } from './move-fixtures';
import { liveTitles, openMoveDialog, openTab, rowMenuButton } from './setup-move';

const d = dictPt.admin.topics;
const m = d.move;

const confirm = (dialog: HTMLElement) => within(dialog).getByRole('button', { name: m.confirm });
const position = (dialog: HTMLElement) => within(dialog).getByLabelText(m.positionLabel) as HTMLSelectElement;
const destination = (dialog: HTMLElement, name: RegExp | string) => within(dialog).getByRole('radio', { name });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.client.adminTopics.list.mockResolvedValue(MOVE_NODES);
  mocks.client.adminTopics.move.mockResolvedValue(B);
  mocks.client.adminTags.list.mockResolvedValue([]);
});

describe('Mover para… — destinations', () => {
  it('parity #8 — lists the root and the live topics, labels the current parent and disables the topic and its descendants', async () => {
    const user = userEvent.setup();
    await openTab('p', <AdminTopicSubtopicsPage />);
    const dialog = await openMoveDialog(user, 'B');

    expect(dialog).toHaveTextContent(m.topicLabel('B'));
    const radios = within(dialog).getAllByRole('radio').map((el) => el.closest('label')!.textContent);
    expect(radios).toEqual([
      m.root, `Programa(${m.currentParent})`, 'A', `B(${m.self})`, `B1(${m.descendant})`, 'C', 'D', 'Biblioteca', 'Livros',
    ]);
    expect(destination(dialog, /^Programa/)).toBeChecked();
    expect(destination(dialog, /^B \(/)).toBeDisabled();
    expect(destination(dialog, /^B1/)).toBeDisabled();
    expect(destination(dialog, 'A')).toBeEnabled();
    // Archived topics are not destinations.
    expect(within(dialog).queryByRole('radio', { name: /Antigo/ })).toBeNull();
    expect(within(dialog).queryByRole('radio', { name: /Acervo/ })).toBeNull();
  });

  it('filters the destinations by title, ignoring case and accents', async () => {
    const user = userEvent.setup();
    await openTab('p', <AdminTopicSubtopicsPage />);
    const dialog = await openMoveDialog(user, 'B');

    await user.type(within(dialog).getByLabelText(m.searchLabel), 'BIBLIO');
    expect(within(dialog).getAllByRole('radio')).toHaveLength(1);
    expect(destination(dialog, 'Biblioteca')).toBeInTheDocument();

    await user.clear(within(dialog).getByLabelText(m.searchLabel));
    await user.type(within(dialog).getByLabelText(m.searchLabel), 'zzz');
    expect(within(dialog).queryByRole('radio')).toBeNull();
    expect(dialog).toHaveTextContent(m.noMatches);
  });
});

describe('Mover para… — the request', () => {
  it('opens on the current place with Mover para cá disabled, and sends nothing for a no-op', async () => {
    const user = userEvent.setup();
    await openTab('p', <AdminTopicSubtopicsPage />);
    const dialog = await openMoveDialog(user, 'B');

    expect(position(dialog)).toHaveValue('after:a');
    expect(Array.from(position(dialog).options).map((o) => o.textContent)).toEqual([
      m.first, m.after('A'), m.after('C'), m.after('D'), m.last,
    ]);
    expect(confirm(dialog)).toBeDisabled();

    await user.selectOptions(position(dialog), m.first);
    expect(confirm(dialog)).toBeEnabled();
    await user.selectOptions(position(dialog), m.after('A'));
    expect(confirm(dialog)).toBeDisabled();
    expect(mocks.client.adminTopics.move).not.toHaveBeenCalled();
  });

  it('with four siblings, moves the second after the third with newSortOrder 2 and shows it third', async () => {
    const user = userEvent.setup();
    await openTab('p', <AdminTopicSubtopicsPage />);
    const dialog = await openMoveDialog(user, 'B');

    await user.selectOptions(position(dialog), m.after('C'));
    mocks.client.adminTopics.list.mockResolvedValue(withOrder(['a', 'c', 'b', 'd']));
    await user.click(confirm(dialog));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(mocks.client.adminTopics.move).toHaveBeenCalledTimes(1);
    expect(mocks.client.adminTopics.move).toHaveBeenCalledWith('b', { newParentId: 'p', newSortOrder: 2 });
    expect(liveTitles()).toEqual(['A', 'C', 'B', 'D']);
    expect(screen.getByText(m.moved)).toBeInTheDocument();
  });

  it('sends 0 for No início and no position for No fim', async () => {
    const user = userEvent.setup();
    await openTab('p', <AdminTopicSubtopicsPage />);

    let dialog = await openMoveDialog(user, 'C');
    await user.selectOptions(position(dialog), m.first);
    await user.click(confirm(dialog));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(mocks.client.adminTopics.move).toHaveBeenLastCalledWith('c', { newParentId: 'p', newSortOrder: 0 });

    dialog = await openMoveDialog(user, 'A');
    await user.selectOptions(position(dialog), m.last);
    await user.click(confirm(dialog));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(mocks.client.adminTopics.move.mock.calls[1]).toStrictEqual(['a', { newParentId: 'p' }]);
  });

  it('parity #7 — moves under another parent — last by default, or after a sibling there — and the row leaves this list', async () => {
    const user = userEvent.setup();
    await openTab('p', <AdminTopicSubtopicsPage />);
    const dialog = await openMoveDialog(user, 'B');

    await user.click(destination(dialog, 'Biblioteca'));
    expect(dialog).toHaveTextContent(m.destinationSummary('Biblioteca'));
    expect(position(dialog)).toHaveValue('last');
    expect(Array.from(position(dialog).options).map((o) => o.textContent)).toEqual([m.first, m.after('Livros'), m.last]);
    await user.selectOptions(position(dialog), m.after('Livros'));
    mocks.client.adminTopics.list.mockResolvedValue(
      MOVE_NODES.map((n) => (n.id === 'b' ? { ...n, parentId: 'q', order: 1 } : n)),
    );
    await user.click(confirm(dialog));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(mocks.client.adminTopics.move).toHaveBeenCalledWith('b', { newParentId: 'q', newSortOrder: 1 });
    expect(liveTitles()).toEqual(['A', 'C', 'D']);
  });

  it('lists a moved topic in its destination\'s Subtópicos', async () => {
    mocks.client.adminTopics.list.mockResolvedValue(
      MOVE_NODES.map((n) => (n.id === 'b' ? { ...n, parentId: 'q', order: 1 } : n)),
    );
    await openTab('q', <AdminTopicSubtopicsPage />);

    expect(liveTitles()).toEqual(['Livros', 'B']);
  });

  it('parity #7 — sends a null parent for Raiz, from the shell\'s menu of the topic itself', async () => {
    const user = userEvent.setup();
    await openTab('b', <AdminTopicSubtopicsPage />);

    await user.click(screen.getByRole('button', { name: d.actions.menuLabel }));
    await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: d.actions.move }));
    const dialog = screen.getByRole('dialog', { name: m.heading });
    await user.click(destination(dialog, m.root));
    await user.click(confirm(dialog));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(mocks.client.adminTopics.move.mock.calls[0]).toStrictEqual(['b', { newParentId: null }]);
  });

  it('parity #8 — shows the cycle message on a 409 and keeps the dialog open with the choices', async () => {
    const user = userEvent.setup();
    mocks.client.adminTopics.move.mockRejectedValue(new Error('WOULD_CYCLE'));
    await openTab('p', <AdminTopicSubtopicsPage />);
    const dialog = await openMoveDialog(user, 'B');

    await user.click(destination(dialog, 'Biblioteca'));
    await user.selectOptions(position(dialog), m.first);
    await user.click(confirm(dialog));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(d.toast.moveCycle);
    expect(screen.getByRole('dialog', { name: m.heading })).toBeInTheDocument();
    expect(destination(dialog, 'Biblioteca')).toBeChecked();
    expect(position(dialog)).toHaveValue('first');
    expect(confirm(dialog)).toBeEnabled();
    expect(mocks.client.adminTopics.list).toHaveBeenCalledTimes(1);
  });
});

describe('Mover para… — the dialog', () => {
  it('closes on Escape and on Cancelar, and gives focus back to the control that opened it', async () => {
    const user = userEvent.setup();
    await openTab('p', <AdminTopicSubtopicsPage />);

    let dialog = await openMoveDialog(user, 'B');
    expect(within(dialog).getByRole('button', { name: m.cancel })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(rowMenuButton('B')).toHaveFocus();

    dialog = await openMoveDialog(user, 'B');
    await user.click(within(dialog).getByRole('button', { name: m.cancel }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(rowMenuButton('B')).toHaveFocus();
    expect(mocks.client.adminTopics.move).not.toHaveBeenCalled();
  });

  it('keeps focus inside: Tab from the last control goes to the first, and back', async () => {
    const user = userEvent.setup();
    await openTab('p', <AdminTopicSubtopicsPage />);
    const dialog = await openMoveDialog(user, 'B');
    await user.selectOptions(position(dialog), m.first);

    confirm(dialog).focus();
    await user.tab();
    expect(within(dialog).getByLabelText(m.searchLabel)).toHaveFocus();
    await user.tab({ shift: true });
    expect(confirm(dialog)).toHaveFocus();
  });

  it('fills the screen below 640 px and is a centred panel from there', async () => {
    const user = userEvent.setup();
    await openTab('p', <AdminTopicSubtopicsPage />);
    const dialog = await openMoveDialog(user, 'B');

    expect(dialog.className).toContain('h-dvh');
    expect(dialog.className).toContain('w-full');
    expect(dialog.className).toContain('sm:max-w-lg');
    for (const control of [confirm(dialog), position(dialog), within(dialog).getByLabelText(m.searchLabel)]) {
      expect(control.className).toContain('min-h-11');
    }
  });
});
