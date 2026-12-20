/**
 * `/admin/tasks/{id}/topics` — the *Tópicos* tab: linked topics as chips with
 * their path, *Adicionar tópico* through the topic picker, the offer rule, the
 * raw-id chip and the refusal. Every change sends the full list of ids.
 * "parity #N" is the row of RFC 0030 *Capability parity*.
 */
import type { ReactNode } from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dictPt } from '@web/i18n/dict-pt';
import { AdminTasksApiError, type TaskDetail } from '@web/lib/admin-tasks-api';

const mocks = vi.hoisted(() => ({
  client: {
    adminTasks: { getById: vi.fn(), update: vi.fn(), archive: vi.fn(), setTaskTopics: vi.fn() },
    adminTopics: { list: vi.fn() },
  },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/admin/tasks/kata/topics',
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

import { topic } from '@web/app/(protected)/admin/topics/[id]/__tests__/fixtures';
import AdminTaskTopicsPage from '../page';
import { renderTaskRoute, task } from '../../__tests__/fixtures';

const d = dictPt.admin.tasks;
const t = d.topics;
const picker = dictPt.admin.topics.picker;

const KIHON = topic('kihon', null, 'Karate Kihon', { status: 'published', order: 0 });
const OI_ZUKI = topic('oi', 'kihon', 'Oi Zuki', { status: 'published', order: 0 });
const CHUDAN = topic('chudan', 'kihon', 'Chūdan Tsuki', {
  status: 'published',
  order: 1,
  tags: [{ id: 'tag-1', name: 'Soco', slug: 'soco' }],
});
const GYAKU = topic('gyaku', 'kihon', 'Gyaku Zuki', { status: 'draft', order: 2 });
const OLD = topic('old', null, 'Kata antigo', { status: 'published', archived: true, order: 1 });
const TOPICS = [KIHON, OI_ZUKI, CHUDAN, GYAKU, OLD];

async function openTab(overrides: Partial<TaskDetail> = {}) {
  mocks.client.adminTasks.getById.mockResolvedValue(task({ status: 'draft', ...overrides }));
  await renderTaskRoute('kata', <AdminTaskTopicsPage />);
  return screen.findByTestId('task-topics');
}

const chips = () =>
  Array.from(document.querySelectorAll('[data-linked-topic-id]')).map((chip) => chip.getAttribute('data-linked-topic-id'));
const chip = (id: string) => document.querySelector(`[data-linked-topic-id="${id}"]`) as HTMLElement;
const addButton = () => screen.getByRole('button', { name: t.add });
const sentIds = () => mocks.client.adminTasks.setTaskTopics.mock.calls.at(-1)?.[1];

async function openPicker(user: ReturnType<typeof userEvent.setup>) {
  await user.click(addButton());
  return screen.findByRole('dialog', { name: t.pickerHeading });
}
const offered = (dialog: HTMLElement) =>
  within(dialog).queryAllByRole('option').map((option) => option.querySelector('.font-medium')?.textContent);

/** The next read of the task answers with this list — what the API stored. */
const nextRead = (overrides: Partial<TaskDetail>) =>
  mocks.client.adminTasks.getById.mockResolvedValue(task({ status: 'draft', ...overrides }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.client.adminTopics.list.mockResolvedValue(TOPICS);
  mocks.client.adminTasks.setTaskTopics.mockResolvedValue(undefined);
});

describe('Tópicos — the tab', () => {
  it('opens at its own address after a reload, third in a bar that reads Conteúdo, Etapas, Tópicos, Ajustes', async () => {
    await openTab();

    const tabs = screen.getByRole('navigation', { name: d.tabs.navLabel });
    expect(within(tabs).getAllByRole('link').map((a) => a.textContent)).toEqual([
      d.tabs.content, d.tabs.stages, d.tabs.topics, d.tabs.settings,
    ]);
    const link = within(tabs).getByRole('link', { name: d.tabs.topics });
    expect(link).toHaveAttribute('href', '/admin/tasks/kata/topics');
    expect(link).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { level: 1, name: 'Kata do mês' })).toBeInTheDocument();
  });

  it('parity #6 — shows each linked topic as a chip with its title, its path and a 44 px remove control', async () => {
    const tab = await openTab({ taskTopicIds: ['oi', 'kihon'] });

    expect(within(tab).getByRole('heading', { name: t.heading(2) })).toBeInTheDocument();
    expect(chips()).toEqual(['oi', 'kihon']);
    expect(chip('oi')).toHaveTextContent('Oi Zuki');
    expect(within(chip('oi')).getByTestId('linked-topic-path')).toHaveTextContent('Karate Kihon');
    expect(within(chip('kihon')).getByTestId('linked-topic-path')).toHaveTextContent(picker.rootPath);
    const remove = within(chip('oi')).getByRole('button', { name: t.remove('Oi Zuki') });
    expect(remove.className).toContain('h-11');
    expect(remove.className).toContain('w-11');
    expect(screen.getByTestId('topics-save-note')).toHaveTextContent(t.savedAtOnce);
    // The shell's two reads, nothing else.
    expect(mocks.client.adminTasks.getById).toHaveBeenCalledTimes(1);
    expect(mocks.client.adminTopics.list).toHaveBeenCalledTimes(1);
  });

  it('shows the empty state with Adicionar tópico when nothing is linked', async () => {
    const tab = await openTab();

    expect(screen.getByTestId('linked-topics-empty')).toHaveTextContent(t.empty);
    expect(within(tab).getByRole('heading', { name: t.heading(0) })).toBeInTheDocument();
    expect(addButton()).toBeInTheDocument();
  });
});

describe('Tópicos — add and remove', () => {
  it('parity #6 — adding a topic found by a partial, unaccented title sends the previous ids plus the new one', async () => {
    const user = userEvent.setup();
    await openTab({ taskTopicIds: ['oi'] });
    const dialog = await openPicker(user);

    expect(within(dialog).getByRole('combobox')).toHaveFocus();
    await user.keyboard('chudan');
    expect(offered(dialog)).toEqual(['Chūdan Tsuki']);
    nextRead({ taskTopicIds: ['oi', 'chudan'] });
    await user.keyboard('{Enter}');

    await waitFor(() => expect(mocks.client.adminTasks.setTaskTopics).toHaveBeenCalledTimes(1));
    expect(mocks.client.adminTasks.setTaskTopics).toHaveBeenCalledWith('kata', ['oi', 'chudan']);
    await waitFor(() => expect(chips()).toEqual(['oi', 'chudan']));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: t.heading(2) })).toBeInTheDocument();
    // One search, no request per keystroke: the task re-read is the only other call.
    expect(mocks.client.adminTopics.list).toHaveBeenCalledTimes(2);
  });

  it('finds a topic by a tag name too', async () => {
    const user = userEvent.setup();
    await openTab();
    const dialog = await openPicker(user);

    await user.keyboard('soco');
    expect(offered(dialog)).toEqual(['Chūdan Tsuki']);
    await user.click(within(dialog).getByRole('option'));

    await waitFor(() => expect(sentIds()).toEqual(['chudan']));
  });

  it('parity #6 — removing a chip sends the list without it', async () => {
    const user = userEvent.setup();
    await openTab({ taskTopicIds: ['oi', 'chudan', 'kihon'] });

    nextRead({ taskTopicIds: ['oi', 'kihon'] });
    await user.click(screen.getByRole('button', { name: t.remove('Chūdan Tsuki') }));

    await waitFor(() => expect(mocks.client.adminTasks.setTaskTopics).toHaveBeenCalledTimes(1));
    expect(mocks.client.adminTasks.setTaskTopics).toHaveBeenCalledWith('kata', ['oi', 'kihon']);
    await waitFor(() => expect(chips()).toEqual(['oi', 'kihon']));
    expect(addButton()).toHaveFocus();
  });

  it('queues a second change made while the first is being saved, built on the first', async () => {
    const user = userEvent.setup();
    let release!: () => void;
    mocks.client.adminTasks.setTaskTopics.mockImplementationOnce(
      () => new Promise<void>((resolve) => { release = resolve; }),
    );
    await openTab({ taskTopicIds: ['oi', 'chudan', 'kihon'] });

    await user.click(screen.getByRole('button', { name: t.remove('Oi Zuki') }));
    await user.click(screen.getByRole('button', { name: t.remove('Chūdan Tsuki') }));
    expect(chips()).toEqual(['kihon']);
    expect(mocks.client.adminTasks.setTaskTopics).toHaveBeenCalledTimes(1);

    nextRead({ taskTopicIds: ['kihon'] });
    release();
    await waitFor(() => expect(mocks.client.adminTasks.setTaskTopics).toHaveBeenCalledTimes(2));
    expect(mocks.client.adminTasks.setTaskTopics.mock.calls.map((call) => call[1])).toEqual([
      ['chudan', 'kihon'],
      ['kihon'],
    ]);
    await waitFor(() => expect(screen.getByTestId('linked-topics')).toHaveAttribute('aria-busy', 'false'));
    expect(chips()).toEqual(['kihon']);
  });

  it('closes the picker on Escape without a request and returns focus to Adicionar tópico', async () => {
    const user = userEvent.setup();
    await openTab();
    await openPicker(user);

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(addButton()).toHaveFocus();
    expect(mocks.client.adminTasks.setTaskTopics).not.toHaveBeenCalled();
  });
});

describe('Tópicos — what is offered', () => {
  it('parity #6 — offers a draft topic while the task is a draft, and never an archived one', async () => {
    const user = userEvent.setup();
    await openTab({ status: 'draft' });

    expect(offered(await openPicker(user))).toEqual(['Karate Kihon', 'Oi Zuki', 'Chūdan Tsuki', 'Gyaku Zuki']);
  });

  it('parity #6 — leaves a draft topic out of the picker of a published task', async () => {
    const user = userEvent.setup();
    await openTab({ status: 'published' });
    const dialog = await openPicker(user);

    expect(offered(dialog)).toEqual(['Karate Kihon', 'Oi Zuki', 'Chūdan Tsuki']);
    await user.keyboard('gyaku');
    expect(offered(dialog)).toEqual([]);
    expect(within(dialog).getByTestId('topic-picker-empty')).toHaveTextContent(picker.noMatches);
  });

  it('never offers a topic already linked', async () => {
    const user = userEvent.setup();
    await openTab({ taskTopicIds: ['oi', 'gyaku'] });

    expect(offered(await openPicker(user))).toEqual(['Karate Kihon', 'Chūdan Tsuki']);
  });
});

describe('Tópicos — nothing dropped, refusals shown', () => {
  it('shows a linked id no loaded topic answers to as a raw-id chip and keeps it in the body of another change', async () => {
    const user = userEvent.setup();
    await openTab({ taskTopicIds: ['ghost-id', 'oi'] });

    expect(chips()).toEqual(['ghost-id', 'oi']);
    expect(chip('ghost-id')).toHaveTextContent('ghost-id');
    expect(chip('ghost-id')).toHaveTextContent(t.unknown);

    const dialog = await openPicker(user);
    await user.keyboard('chudan');
    await user.click(within(dialog).getByRole('option'));
    await waitFor(() => expect(sentIds()).toEqual(['ghost-id', 'oi', 'chudan']));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: t.remove('Oi Zuki') }));
    await waitFor(() => expect(sentIds()).toEqual(['ghost-id']));

    // Only the operator removes it.
    await waitFor(() => expect(chips()).toEqual(['ghost-id', 'oi']));
    await user.click(screen.getByRole('button', { name: t.remove('ghost-id') }));
    await waitFor(() => expect(sentIds()).toEqual(['oi']));
  });

  it('parity #6 — shows today\'s message on a LINKED_TOPIC_NOT_PUBLISHED refusal and puts the saved chips back', async () => {
    const user = userEvent.setup();
    mocks.client.adminTasks.setTaskTopics.mockRejectedValue(
      new AdminTasksApiError('LINKED_TOPIC_NOT_PUBLISHED', 409, { unpublished: ['chudan'] }),
    );
    await openTab({ status: 'published', taskTopicIds: ['oi'] });
    const dialog = await openPicker(user);

    await user.keyboard('chudan');
    await user.click(within(dialog).getByRole('option'));

    expect(await screen.findByRole('alert')).toHaveTextContent(d.errors.linkedTopicNotPublished);
    expect(chips()).toEqual(['oi']);
    expect(screen.getByRole('heading', { name: t.heading(1) })).toBeInTheDocument();
    expect(mocks.client.adminTasks.getById).toHaveBeenCalledTimes(1);
  });

  it('shows a translated message, never the raw code, when a change fails for another reason', async () => {
    const user = userEvent.setup();
    mocks.client.adminTasks.setTaskTopics.mockRejectedValue(new AdminTasksApiError('SET_TASK_TOPICS_FAILED', 500));
    await openTab({ taskTopicIds: ['oi', 'chudan'] });

    await user.click(screen.getByRole('button', { name: t.remove('Oi Zuki') }));

    expect(await screen.findByRole('alert')).toHaveTextContent(d.errors.failedTopicLinks);
    expect(screen.queryByText(/SET_TASK_TOPICS_FAILED/)).not.toBeInTheDocument();
    expect(chips()).toEqual(['oi', 'chudan']);
  });
});
