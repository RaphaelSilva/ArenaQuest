/**
 * Reordering among siblings in *Subtópicos*: *Mover para cima* / *Mover para
 * baixo* in the row menu (the keyboard and touch path) and native drag — each
 * one move request whose position follows the move contract, then a refresh;
 * archived rows take no part; a failure restores the server's order.
 */
import type { ReactNode } from 'react';
import { createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react';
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
import { chooseRowAction, liveTitles, openRowMenu, openTab, rowMenuButton, rowOf } from './setup-move';

const d = dictPt.admin.topics;

const handleOf = (title: string) => within(rowOf(title)).getByTestId('subtopic-drag-handle');

/** jsdom's drag events carry no pointer position; a browser's do. */
function fireAt(type: 'dragOver' | 'drop', el: HTMLElement, clientY: number) {
  const event = createEvent[type](el);
  Object.defineProperty(event, 'clientY', { value: clientY });
  fireEvent(el, event);
}

/** Drags `source` onto the upper (`before`) or lower (`after`) half of `target`. */
function drag(source: string, target: string, edge: 'before' | 'after') {
  const row = rowOf(target);
  row.getBoundingClientRect = () => ({ top: 100, height: 40 }) as DOMRect;
  const clientY = edge === 'before' ? 105 : 135;
  fireEvent.dragStart(handleOf(source));
  fireAt('dragOver', row, clientY);
  const shown = row.getAttribute('data-drop-edge');
  fireAt('drop', row, clientY);
  fireEvent.dragEnd(handleOf(source));
  return shown;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.client.adminTopics.list.mockResolvedValue(MOVE_NODES);
  mocks.client.adminTopics.move.mockResolvedValue(B);
  mocks.client.adminTags.list.mockResolvedValue([]);
});

describe('Subtópicos — Mover para cima / Mover para baixo', () => {
  it('disables up on the first live sibling and down on the last', async () => {
    const user = userEvent.setup();
    await openTab('p', <AdminTopicSubtopicsPage />);

    let menu = await openRowMenu(user, 'A');
    expect(within(menu).getByRole('menuitem', { name: d.actions.moveUp })).toBeDisabled();
    expect(within(menu).getByRole('menuitem', { name: d.actions.moveDown })).toBeEnabled();
    await user.keyboard('{Escape}');

    // D is the last live one: the archived Antigo after it does not count.
    menu = await openRowMenu(user, 'D');
    expect(within(menu).getByRole('menuitem', { name: d.actions.moveUp })).toBeEnabled();
    expect(within(menu).getByRole('menuitem', { name: d.actions.moveDown })).toBeDisabled();
    await user.keyboard('{Escape}');

    menu = await openRowMenu(user, 'B');
    expect(within(menu).getByRole('menuitem', { name: d.actions.moveUp })).toBeEnabled();
    expect(within(menu).getByRole('menuitem', { name: d.actions.moveDown })).toBeEnabled();
  });

  it('parity #6 — moves down past the next sibling with one request and refreshes the list', async () => {
    const user = userEvent.setup();
    await openTab('p', <AdminTopicSubtopicsPage />);

    mocks.client.adminTopics.list.mockResolvedValue(withOrder(['a', 'c', 'b', 'd']));
    await chooseRowAction(user, 'B', d.actions.moveDown);

    await waitFor(() => expect(liveTitles()).toEqual(['A', 'C', 'B', 'D']));
    expect(mocks.client.adminTopics.move).toHaveBeenCalledTimes(1);
    expect(mocks.client.adminTopics.move).toHaveBeenCalledWith('b', { newParentId: 'p', newSortOrder: 2 });
    expect(mocks.client.adminTopics.list).toHaveBeenCalledTimes(2);
    expect(screen.getByText(d.toast.orderSaved)).toBeInTheDocument();
  });

  it('parity #6 — moves up before the previous sibling', async () => {
    const user = userEvent.setup();
    await openTab('p', <AdminTopicSubtopicsPage />);

    await chooseRowAction(user, 'C', d.actions.moveUp);

    await waitFor(() => expect(mocks.client.adminTopics.move).toHaveBeenCalledTimes(1));
    expect(mocks.client.adminTopics.move).toHaveBeenCalledWith('c', { newParentId: 'p', newSortOrder: 1 });
  });

  it('counts an archived sibling that sorts first, so the topic still lands beside the live one', async () => {
    const user = userEvent.setup();
    // Antigo(-1) A(0) B(1) C(2) D(3): after C, with B taken out, is index 3.
    mocks.client.adminTopics.list.mockResolvedValue(MOVE_NODES.map((n) => (n.id === 'old' ? { ...n, order: -1 } : n)));
    await openTab('p', <AdminTopicSubtopicsPage />);

    await chooseRowAction(user, 'B', d.actions.moveDown);

    await waitFor(() => expect(mocks.client.adminTopics.move).toHaveBeenCalledTimes(1));
    expect(mocks.client.adminTopics.move).toHaveBeenCalledWith('b', { newParentId: 'p', newSortOrder: 3 });
  });

  it('works with the keyboard alone, step after step from the same row', async () => {
    const user = userEvent.setup();
    await openTab('p', <AdminTopicSubtopicsPage />);

    rowMenuButton('B').focus();
    mocks.client.adminTopics.list.mockResolvedValue(withOrder(['a', 'c', 'b', 'd']));
    // Enter opens on Renomear; Mover para baixo is the fourth entry.
    await user.keyboard('{Enter}{ArrowDown}{ArrowDown}{ArrowDown}{Enter}');
    await waitFor(() => expect(liveTitles()).toEqual(['A', 'C', 'B', 'D']));
    expect(rowMenuButton('B')).toHaveFocus();

    mocks.client.adminTopics.list.mockResolvedValue(withOrder(['a', 'c', 'd', 'b']));
    await user.keyboard('{Enter}{ArrowDown}{ArrowDown}{ArrowDown}{Enter}');
    await waitFor(() => expect(liveTitles()).toEqual(['A', 'C', 'D', 'B']));
    expect(mocks.client.adminTopics.move).toHaveBeenCalledTimes(2);
    expect(mocks.client.adminTopics.move).toHaveBeenLastCalledWith('b', { newParentId: 'p', newSortOrder: 3 });
    expect(rowMenuButton('B')).toHaveFocus();
  });

  it('restores the server order and says why when the move fails', async () => {
    const user = userEvent.setup();
    mocks.client.adminTopics.move.mockRejectedValue(new Error('boom'));
    await openTab('p', <AdminTopicSubtopicsPage />);

    await chooseRowAction(user, 'B', d.actions.moveDown);

    expect(await screen.findByText(d.move.reorderFailed)).toBeInTheDocument();
    expect(mocks.client.adminTopics.list).toHaveBeenCalledTimes(2);
    expect(liveTitles()).toEqual(['A', 'B', 'C', 'D']);
  });
});

describe('Subtópicos — drag', () => {
  it('gives every live row a handle and none to an archived one', async () => {
    await openTab('p', <AdminTopicSubtopicsPage />);

    expect(screen.getAllByTestId('subtopic-drag-handle')).toHaveLength(4);
    expect(handleOf('A')).toHaveAttribute('draggable', 'true');
    expect(within(rowOf('Antigo')).queryByTestId('subtopic-drag-handle')).toBeNull();
  });

  it('parity #6 — sends one move with the helper\'s position when a row is dropped below another', async () => {
    await openTab('p', <AdminTopicSubtopicsPage />);

    mocks.client.adminTopics.list.mockResolvedValue(withOrder(['b', 'c', 'd', 'a']));
    expect(drag('A', 'D', 'after')).toBe('after');

    await waitFor(() => expect(liveTitles()).toEqual(['B', 'C', 'D', 'A']));
    expect(mocks.client.adminTopics.move).toHaveBeenCalledTimes(1);
    // B C D Antigo with A taken out: after D is index 3.
    expect(mocks.client.adminTopics.move).toHaveBeenCalledWith('a', { newParentId: 'p', newSortOrder: 3 });
    expect(rowOf('D')).not.toHaveAttribute('data-drop-edge');
  });

  it('drops above a row at that row\'s index', async () => {
    await openTab('p', <AdminTopicSubtopicsPage />);

    expect(drag('D', 'B', 'before')).toBe('before');

    await waitFor(() => expect(mocks.client.adminTopics.move).toHaveBeenCalledTimes(1));
    expect(mocks.client.adminTopics.move).toHaveBeenCalledWith('d', { newParentId: 'p', newSortOrder: 1 });
  });

  it('sends nothing for a drop that changes nothing, or onto an archived row', async () => {
    await openTab('p', <AdminTopicSubtopicsPage />);

    drag('B', 'C', 'before');
    drag('B', 'A', 'after');
    drag('B', 'B', 'after');
    drag('B', 'Antigo', 'after');

    await Promise.resolve();
    expect(mocks.client.adminTopics.move).not.toHaveBeenCalled();
  });

  it('restores the server order and says why when a dragged move fails', async () => {
    mocks.client.adminTopics.move.mockRejectedValue(new Error('boom'));
    await openTab('p', <AdminTopicSubtopicsPage />);

    drag('A', 'C', 'after');

    expect(await screen.findByText(d.move.reorderFailed)).toBeInTheDocument();
    expect(mocks.client.adminTopics.list).toHaveBeenCalledTimes(2);
    expect(liveTitles()).toEqual(['A', 'B', 'C', 'D']);
  });
});
