import type { ReactNode } from 'react';
import { render, screen, within } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';
import { DictProvider } from '@web/context/dict-context';
import { dictPt } from '@web/i18n/dict-pt';
import type { TopicNode } from '@web/lib/admin-topics-api';
import { topic } from '../[id]/__tests__/fixtures';
import { MOVE_NODES } from '../[id]/subtopics/__tests__/move-fixtures';

const d = dictPt.admin.topics;
type User = ReturnType<typeof userEvent.setup>;

/**
 * `MOVE_NODES` — the roots Programa and Biblioteca and the archived root
 * "Acervo antigo" — plus a third live root, Extras, which sorts after the
 * archived one.
 */
export const EXTRAS = topic('r', null, 'Extras', { order: 3 });
export const START_NODES: TopicNode[] = [...MOVE_NODES, EXTRAS];

/** `START_NODES` with the roots renumbered in the given order. */
export function withRootOrder(ids: readonly string[]): TopicNode[] {
  return START_NODES.map((n) => (ids.includes(n.id) ? { ...n, order: ids.indexOf(n.id) } : n));
}

/** Renders a page in Portuguese — the default language. */
export function renderPt(page: ReactNode) {
  return render(<DictProvider value={dictPt}>{page}</DictProvider>);
}

export const rootsSection = () => screen.getByTestId('root-topics');
export const rootRows = () => within(rootsSection()).getAllByTestId('subtopic-row');
export const rootRowOf = (title: string) =>
  rootRows().find((row) => within(row).queryByRole('button', { name: d.actions.rowMenuLabel(title) }))!;
/** The titles of the live roots, top to bottom. */
export const liveRootTitles = () =>
  within(within(rootsSection()).getByRole('list', { name: d.start.rootsHeading }))
    .getAllByTestId('subtopic-row')
    .map((row) => within(row).getAllByRole('link')[0].querySelector('span')!.textContent);

export async function openRootMenu(user: User, title: string) {
  await user.click(within(rootRowOf(title)).getByRole('button', { name: d.actions.rowMenuLabel(title) }));
  return screen.getByRole('menu');
}

export async function chooseRootAction(user: User, title: string, label: string) {
  await user.click(within(await openRootMenu(user, title)).getByRole('menuitem', { name: label }));
}
