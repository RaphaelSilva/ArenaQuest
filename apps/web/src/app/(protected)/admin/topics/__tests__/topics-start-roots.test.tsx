/**
 * *Tópicos raiz* on the start screen: the same rows and menu as *Subtópicos*,
 * reordered by the menu and by drag with `newParentId: null`, the archived
 * group and the show-archived toggle — one stored choice, shared with
 * *Subtópicos*.
 */
import type { ReactNode } from 'react';
import { createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
  usePathname: () => '/admin/topics',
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

import { SHOW_ARCHIVED_KEY } from '@web/components/admin/topics/use-show-archived';
import { renderTopicRoute } from '../[id]/__tests__/fixtures';
import AdminTopicSubtopicsPage from '../[id]/subtopics/page';
import { P } from '../[id]/subtopics/__tests__/move-fixtures';
import AdminTopicsPage from '../page';
import {
  START_NODES,
  chooseRootAction,
  liveRootTitles,
  openRootMenu,
  renderPt,
  rootRowOf,
  rootRows,
  rootsSection,
  withRootOrder,
} from './setup-start';

const d = dictPt.admin.topics;

async function openStart() {
  const utils = renderPt(<AdminTopicsPage />);
  await screen.findByTestId('root-topics');
  return utils;
}

const toggle = () => screen.getByRole('checkbox', { name: d.start.showArchived });

/** jsdom's drag events carry no pointer position; a browser's do. */
function fireAt(type: 'dragOver' | 'drop', el: HTMLElement, clientY: number) {
  const event = createEvent[type](el);
  Object.defineProperty(event, 'clientY', { value: clientY });
  fireEvent(el, event);
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  mocks.client.adminTopics.list.mockResolvedValue(START_NODES);
  mocks.client.adminTopics.move.mockResolvedValue(P);
  mocks.client.adminTags.list.mockResolvedValue([]);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('Tópicos raiz — rows', () => {
  it('lists the roots in order, each with its status, subtopic count and link', async () => {
    await openStart();

    expect(liveRootTitles()).toEqual(['Programa', 'Biblioteca', 'Extras']);
    const programa = rootRowOf('Programa');
    // Programa has five children, the archived one included.
    expect(within(programa).getByText(d.subtopics.count(5))).toBeInTheDocument();
    expect(within(programa).getByText(d.detail.statusDraft)).toBeInTheDocument();
    expect(within(programa).getAllByRole('link')[0]).toHaveAttribute('href', '/admin/topics/p');
    expect(within(rootRowOf('Extras')).getByText(d.subtopics.count(0))).toBeInTheDocument();
    // Only roots: no child of Programa is a row here.
    expect(rootRows()).toHaveLength(4);
  });

  it('offers the same menu as a subtopic row', async () => {
    const user = userEvent.setup();
    await openStart();

    const menu = await openRootMenu(user, 'Biblioteca');
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      d.actions.rename,
      d.actions.move,
      d.actions.moveUp,
      d.actions.moveDown,
      d.actions.archive,
    ]);
  });

  it('parity #4 — opens Renomear and Mover para… from a root row', async () => {
    const user = userEvent.setup();
    const first = await openStart();

    await chooseRootAction(user, 'Biblioteca', d.actions.rename);
    expect(screen.getByRole('dialog', { name: d.actions.renameHeading })).toBeInTheDocument();
    first.unmount();

    await openStart();
    await chooseRootAction(user, 'Biblioteca', d.actions.move);
    expect(screen.getByRole('dialog', { name: d.move.heading })).toBeInTheDocument();
  });

  it('parity #9 — archives a root after the confirmation', async () => {
    const user = userEvent.setup();
    mocks.client.adminTopics.archive.mockResolvedValue(undefined);
    await openStart();

    await chooseRootAction(user, 'Extras', d.actions.archive);
    expect(screen.getByText(d.confirm.archiveMessage('Extras'))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: d.confirm.confirmButton }));

    await waitFor(() => expect(mocks.client.adminTopics.archive).toHaveBeenCalledWith('r'));
    await waitFor(() => expect(mocks.client.adminTopics.list).toHaveBeenCalledTimes(2));
  });
});

describe('Tópicos raiz — reorder', () => {
  it('parity #6 — moves a root down from the menu with one request to the root level', async () => {
    const user = userEvent.setup();
    await openStart();

    mocks.client.adminTopics.list.mockResolvedValue(withRootOrder(['q', 'p', 'oldroot', 'r']));
    await chooseRootAction(user, 'Programa', d.actions.moveDown);

    await waitFor(() => expect(liveRootTitles()).toEqual(['Biblioteca', 'Programa', 'Extras']));
    expect(mocks.client.adminTopics.move).toHaveBeenCalledTimes(1);
    expect(mocks.client.adminTopics.move).toHaveBeenCalledWith('p', { newParentId: null, newSortOrder: 1 });
  });

  it('moves a root up past the archived one between them', async () => {
    const user = userEvent.setup();
    await openStart();

    // Extras sits after the archived root; its previous live sibling is Biblioteca.
    await chooseRootAction(user, 'Extras', d.actions.moveUp);

    await waitFor(() => expect(mocks.client.adminTopics.move).toHaveBeenCalledTimes(1));
    expect(mocks.client.adminTopics.move).toHaveBeenCalledWith('r', { newParentId: null, newSortOrder: 1 });
  });

  it('disables up on the first live root and down on the last', async () => {
    const user = userEvent.setup();
    await openStart();

    let menu = await openRootMenu(user, 'Programa');
    expect(within(menu).getByRole('menuitem', { name: d.actions.moveUp })).toBeDisabled();
    await user.keyboard('{Escape}');
    menu = await openRootMenu(user, 'Extras');
    expect(within(menu).getByRole('menuitem', { name: d.actions.moveDown })).toBeDisabled();
  });

  it('parity #6 — reorders by drag with one request to the root level', async () => {
    await openStart();

    const target = rootRowOf('Programa');
    target.getBoundingClientRect = () => ({ top: 100, height: 40 }) as DOMRect;
    const handle = within(rootRowOf('Extras')).getByTestId('subtopic-drag-handle');
    fireEvent.dragStart(handle);
    fireAt('dragOver', target, 105);
    expect(target).toHaveAttribute('data-drop-edge', 'before');
    fireAt('drop', target, 105);
    fireEvent.dragEnd(handle);

    await waitFor(() => expect(mocks.client.adminTopics.move).toHaveBeenCalledTimes(1));
    expect(mocks.client.adminTopics.move).toHaveBeenCalledWith('r', { newParentId: null, newSortOrder: 0 });
  });
});

describe('Tópicos raiz — archived', () => {
  it('parity #23 — shows an archived root by default, dimmed, in a group after the live ones', async () => {
    await openStart();

    expect(toggle()).toBeChecked();
    const group = within(rootsSection()).getByRole('list', { name: d.subtopics.archivedGroup });
    const row = within(group).getByTestId('subtopic-row');
    expect(row).toHaveTextContent('Acervo antigo');
    expect(row.querySelector('.opacity-50')).not.toBeNull();
    expect(rootRows().at(-1)).toBe(row);
    // An archived root takes no part in the reorder.
    expect(within(row).queryByTestId('subtopic-drag-handle')).not.toBeInTheDocument();
  });

  it('parity #23 — hides the archived group with the toggle, and the choice survives a reload', async () => {
    const user = userEvent.setup();
    const first = await openStart();

    await user.click(toggle());
    expect(screen.queryByText('Acervo antigo')).not.toBeInTheDocument();
    expect(liveRootTitles()).toEqual(['Programa', 'Biblioteca', 'Extras']);
    expect(window.localStorage.getItem(SHOW_ARCHIVED_KEY)).toBe('false');

    first.unmount();
    await openStart();
    expect(toggle()).not.toBeChecked();
    expect(screen.queryByText('Acervo antigo')).not.toBeInTheDocument();

    await user.click(toggle());
    expect(screen.getByText('Acervo antigo')).toBeInTheDocument();
    expect(window.localStorage.getItem(SHOW_ARCHIVED_KEY)).toBe('true');
  });

  it('offers no toggle when no root is archived', async () => {
    mocks.client.adminTopics.list.mockResolvedValue(START_NODES.filter((n) => n.id !== 'oldroot'));
    await openStart();
    expect(screen.queryByRole('checkbox', { name: d.start.showArchived })).not.toBeInTheDocument();
  });

  it('shows archived roots when storage is unavailable', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    await openStart();
    expect(screen.getByText('Acervo antigo')).toBeInTheDocument();
  });

  it('parity #23 — applies the same stored choice on Subtópicos', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(SHOW_ARCHIVED_KEY, 'false');

    await renderTopicRoute('p', <AdminTopicSubtopicsPage />);
    const tab = await screen.findByTestId('topic-subtopics');
    expect(within(tab).queryByText('Antigo')).not.toBeInTheDocument();
    expect(within(tab).getAllByTestId('subtopic-row')).toHaveLength(4);

    await user.click(within(tab).getByRole('checkbox', { name: d.start.showArchived }));
    expect(within(tab).getByText('Antigo')).toBeInTheDocument();
    expect(window.localStorage.getItem(SHOW_ARCHIVED_KEY)).toBe('true');
  });
});
