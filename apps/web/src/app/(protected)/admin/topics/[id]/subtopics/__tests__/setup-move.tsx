import type { ReactNode } from 'react';
import { screen, within } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';
import { dictPt } from '@web/i18n/dict-pt';
import { renderTopicRoute } from '../../__tests__/fixtures';

const d = dictPt.admin.topics;
type User = ReturnType<typeof userEvent.setup>;

export const rows = () => screen.getAllByTestId('subtopic-row');
export const rowOf = (title: string) =>
  rows().find((row) => within(row).queryByRole('button', { name: d.actions.rowMenuLabel(title) }))!;
/** The titles of the live rows, top to bottom. */
export const liveTitles = () =>
  within(screen.getByRole('list', { name: d.tabs.subtopics }))
    .getAllByTestId('subtopic-row')
    .map((row) => within(row).getAllByRole('link')[0].querySelector('span')!.textContent);

export async function openTab(id: string, page: ReactNode) {
  await renderTopicRoute(id, page);
  return screen.findByTestId('topic-subtopics');
}

export const rowMenuButton = (title: string) =>
  within(rowOf(title)).getByRole('button', { name: d.actions.rowMenuLabel(title) });

export async function openRowMenu(user: User, title: string) {
  await user.click(rowMenuButton(title));
  return screen.getByRole('menu');
}

export async function chooseRowAction(user: User, title: string, label: string) {
  await user.click(within(await openRowMenu(user, title)).getByRole('menuitem', { name: label }));
}

/** Opens *Mover para…* from a row's menu and returns the dialog. */
export async function openMoveDialog(user: User, title: string) {
  await chooseRowAction(user, title, d.actions.move);
  return screen.getByRole('dialog', { name: d.move.heading });
}
