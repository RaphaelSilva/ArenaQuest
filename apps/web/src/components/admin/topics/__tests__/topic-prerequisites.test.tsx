/**
 * `/admin/topics/{id}/settings` — prerequisites picked by title: chips with
 * titles, the picker behind *Adicionar pré-requisito*, the raw-id chip for an
 * id no loaded topic answers to, and a request body that is still a list of ids.
 */
import type { ReactNode } from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dictPt } from '@web/i18n/dict-pt';

const mocks = vi.hoisted(() => ({
  client: {
    adminTopics: { list: vi.fn(), update: vi.fn(), archive: vi.fn() },
    adminTags: { list: vi.fn() },
  },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/admin/topics/kyu8/settings',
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

import AdminTopicSettingsPage from '@web/app/(protected)/admin/topics/[id]/settings/page';
import { KYU8, KYU9, KYU9_CHILD, OTHER_ROOT, PROGRAMA, renderTopicRoute, topic } from '@web/app/(protected)/admin/topics/[id]/__tests__/fixtures';

const d = dictPt.admin.topics;
const p = d.prereqs;

const CHUDAN = topic('chudan', 'root2', 'Chūdan Tsuki', {
  order: 0,
  tags: [{ id: 'tag-2', name: 'Soco', slug: 'soco' }],
});
const listWith = (prerequisiteIds: string[]) => [
  PROGRAMA,
  OTHER_ROOT,
  KYU9,
  { ...KYU8, prerequisiteIds },
  KYU9_CHILD,
  CHUDAN,
];

async function openTab(prerequisiteIds: string[]) {
  mocks.client.adminTopics.list.mockResolvedValue(listWith(prerequisiteIds));
  await renderTopicRoute('kyu8', <AdminTopicSettingsPage />);
  await screen.findByRole('heading', { level: 2, name: p.heading });
}

const chips = () =>
  Array.from(screen.getByTestId('topic-settings').querySelectorAll('[data-prerequisite-id]')).map((chip) =>
    chip.getAttribute('data-prerequisite-id'),
  );
const addButton = () => screen.getByRole('button', { name: p.add });
const saveButton = () => screen.getByRole('button', { name: d.content.save });
const sentIds = () => mocks.client.adminTopics.update.mock.calls.at(-1)?.[1].prerequisiteIds;

async function openPicker(user: ReturnType<typeof userEvent.setup>) {
  await user.click(addButton());
  const dialog = screen.getByRole('dialog', { name: p.pickerHeading });
  return { dialog, search: within(dialog).getByRole('combobox', { name: p.searchLabel }) };
}

const offered = (dialog: HTMLElement) =>
  within(dialog).getAllByRole('option').map((o) => o.querySelector('span > span')?.textContent);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.client.adminTopics.update.mockResolvedValue(KYU8);
});

describe('Ajustes tab — prerequisites by title', () => {
  it('shows each stored id as a chip with the topic title, and an empty state for none', async () => {
    await openTab(['kyu9', 'kata']);

    const list = screen.getByRole('list', { name: p.heading });
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['9º Kyu', 'Kata']);
    expect(within(list).getByRole('button', { name: p.remove('9º Kyu') }).className).toContain('h-11');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('says so when there is no prerequisite', async () => {
    await openTab([]);

    expect(screen.getByTestId('topic-prereqs-empty')).toHaveTextContent(p.empty);
    expect(chips()).toEqual([]);
  });

  it('parity #15 — adds a prerequisite found by an unaccented title and saves its id', async () => {
    const user = userEvent.setup();
    await openTab(['kyu9']);

    const { dialog, search } = await openPicker(user);
    expect(search).toHaveFocus();
    await user.type(search, 'chudan');
    await user.click(within(dialog).getByRole('option', { name: /^Chūdan Tsuki/ }));

    // Picking closes the picker, adds the chip and saves nothing by itself.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(addButton()).toHaveFocus();
    expect(chips()).toEqual(['kyu9', 'chudan']);
    expect(mocks.client.adminTopics.update).not.toHaveBeenCalled();

    await user.click(saveButton());
    await waitFor(() => expect(mocks.client.adminTopics.update).toHaveBeenCalledTimes(1));
    expect(mocks.client.adminTopics.update.mock.calls[0][0]).toBe('kyu8');
    expect(sentIds()).toEqual(['kyu9', 'chudan']);
  });

  it('adds a prerequisite found by a tag name, with the keyboard alone', async () => {
    const user = userEvent.setup();
    await openTab([]);

    await openPicker(user);
    await user.keyboard('soco{Enter}');

    expect(chips()).toEqual(['chudan']);
    // Enter in the picker chose a topic: it did not submit the settings form.
    expect(mocks.client.adminTopics.update).not.toHaveBeenCalled();
  });

  it('parity #15 — removes a chip and saves the list without it', async () => {
    const user = userEvent.setup();
    await openTab(['kyu9', 'kata']);

    await user.click(screen.getByRole('button', { name: p.remove('9º Kyu') }));
    expect(chips()).toEqual(['kata']);

    await user.click(saveButton());
    await waitFor(() => expect(mocks.client.adminTopics.update).toHaveBeenCalledTimes(1));
    expect(sentIds()).toEqual(['kata']);
  });

  it('shows an id no loaded topic answers to as a raw-id chip and keeps it on save', async () => {
    const user = userEvent.setup();
    await openTab(['ghost-123', 'kyu9']);

    const ghost = screen.getByTestId('topic-settings').querySelector('[data-prerequisite-id="ghost-123"]');
    expect(ghost).toHaveTextContent('ghost-123');
    expect(ghost).toHaveTextContent(p.unknown);

    // A save that did not remove it still carries it, in place.
    await user.click(screen.getByRole('button', { name: p.remove('9º Kyu') }));
    await user.click(saveButton());
    await waitFor(() => expect(mocks.client.adminTopics.update).toHaveBeenCalledTimes(1));
    expect(sentIds()).toEqual(['ghost-123']);

    // Only the operator removes it.
    await user.click(screen.getByRole('button', { name: p.remove('ghost-123') }));
    await user.click(saveButton());
    await waitFor(() => expect(mocks.client.adminTopics.update).toHaveBeenCalledTimes(2));
    expect(sentIds()).toEqual([]);
  });

  it('offers neither the topic itself nor a topic already chosen', async () => {
    const user = userEvent.setup();
    await openTab(['kyu9']);

    const { dialog } = await openPicker(user);
    // Not 8º Kyu (the topic) and not 9º Kyu (chosen).
    expect(offered(dialog)).toEqual(['Programa', 'Kata', 'Biblioteca', 'Chūdan Tsuki']);

    await user.click(within(dialog).getByRole('option', { name: /^Kata/ }));
    const again = await openPicker(user);
    expect(offered(again.dialog)).toEqual(['Programa', 'Biblioteca', 'Chūdan Tsuki']);
  });

  it('closes the picker with Escape without changing anything', async () => {
    const user = userEvent.setup();
    await openTab(['kyu9']);

    await openPicker(user);
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(addButton()).toHaveFocus();
    expect(chips()).toEqual(['kyu9']);
    expect(saveButton()).toBeDisabled();
  });

  it('shows an API refusal inline and keeps the chips as chosen', async () => {
    mocks.client.adminTopics.update.mockRejectedValue(new Error('Prerequisite would create a cycle'));
    const user = userEvent.setup();
    await openTab(['kyu9']);

    const { dialog } = await openPicker(user);
    await user.click(within(dialog).getByRole('option', { name: /^Kata/ }));
    await user.click(saveButton());

    expect(await screen.findByRole('alert')).toHaveTextContent('Prerequisite would create a cycle');
    expect(chips()).toEqual(['kyu9', 'kata']);
    expect(screen.getByTestId('topic-settings-unsaved')).toHaveTextContent(d.content.unsaved);
    expect(saveButton()).toBeEnabled();
  });
});
