/**
 * The start screen, `/admin/topics`: search with paths, *Continuar editando*,
 * *Novo tópico raiz* and the loading, empty and failed-load states. The root
 * list has its own file, `topics-start-roots.test.tsx`.
 */
import type { ReactNode } from 'react';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dictPt } from '@web/i18n/dict-pt';

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  client: {
    adminTopics: { list: vi.fn(), update: vi.fn(), create: vi.fn(), archive: vi.fn(), move: vi.fn() },
    adminTags: { list: vi.fn() },
    adminMedia: { list: vi.fn() },
  },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: mocks.push }),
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

import { RECENT_TOPICS_KEY } from '@web/components/admin/topics/recent-topics';
import { renderTopicRoute, topic } from '../[id]/__tests__/fixtures';
import { BOOKS } from '../[id]/subtopics/__tests__/move-fixtures';
import AdminTopicsPage from '../page';
import { START_NODES, renderPt } from './setup-start';

const d = dictPt.admin.topics;

const TAGGED = START_NODES.map((n) =>
  n.id === BOOKS.id ? { ...n, tags: [{ id: 'tag-1', name: 'Kihon', slug: 'kihon' }] } : n,
);

async function openStart() {
  renderPt(<AdminTopicsPage />);
  await screen.findByTestId('root-topics');
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  mocks.client.adminTopics.list.mockResolvedValue(TAGGED);
  mocks.client.adminTags.list.mockResolvedValue([]);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('Start screen — layout', () => {
  it('parity #1 — shows search, the root topics and Novo tópico raiz, and no tree or editor pane', async () => {
    await openStart();

    expect(screen.getByRole('heading', { level: 1, name: d.title })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: d.start.searchLabel })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: d.start.rootsHeading })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: d.newRootButton })).toBeInTheDocument();
    expect(mocks.client.adminTopics.list).toHaveBeenCalledTimes(1);

    // No form of the old detail pane, and no request for a topic's media.
    expect(screen.queryByRole('textbox', { name: d.detail.titleLabel })).not.toBeInTheDocument();
    expect(mocks.client.adminMedia.list).not.toHaveBeenCalled();
  });

  it('shows a loading status until the list arrives', async () => {
    let resolve!: (nodes: typeof TAGGED) => void;
    mocks.client.adminTopics.list.mockReturnValue(new Promise((r) => { resolve = r; }));
    renderPt(<AdminTopicsPage />);

    expect(screen.getByRole('status', { name: d.start.loading })).toBeInTheDocument();
    resolve(TAGGED);
    expect(await screen.findByTestId('root-topics')).toBeInTheDocument();
  });

  it('shows an empty state with Novo tópico raiz when there is no topic at all', async () => {
    mocks.client.adminTopics.list.mockResolvedValue([]);
    renderPt(<AdminTopicsPage />);

    const empty = await screen.findByTestId('topics-start-empty');
    expect(within(empty).getByText(d.empty)).toBeInTheDocument();
    expect(within(empty).getByRole('button', { name: d.newRootButton })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: d.newRootButton })).toHaveLength(1);
    expect(screen.queryByTestId('root-topics')).not.toBeInTheDocument();
  });

  it('shows the error with a retry when the list fails to load, and recovers', async () => {
    const user = userEvent.setup();
    mocks.client.adminTopics.list.mockRejectedValueOnce(new Error('boom'));
    renderPt(<AdminTopicsPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent(d.errorLoading);
    expect(screen.queryByTestId('root-topics')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: d.start.retry }));
    expect(await screen.findByTestId('root-topics')).toBeInTheDocument();
    expect(mocks.client.adminTopics.list).toHaveBeenCalledTimes(2);
  });
});

describe('Start screen — search', () => {
  it('lists nothing until something is typed', async () => {
    await openStart();
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.queryByTestId('topic-picker-empty')).not.toBeInTheDocument();
  });

  it('parity #1 — finds a topic by a partial title, shows its path and links to it', async () => {
    const user = userEvent.setup();
    await openStart();

    await user.type(screen.getByRole('combobox', { name: d.start.searchLabel }), 'livr');

    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(1);
    expect(options[0]).toHaveTextContent('Livros');
    expect(options[0]).toHaveTextContent('Biblioteca');
    expect(options[0]).toHaveAttribute('href', '/admin/topics/x');
  });

  it('finds a topic by a tag', async () => {
    const user = userEvent.setup();
    await openStart();

    await user.type(screen.getByRole('combobox', { name: d.start.searchLabel }), 'kiho');

    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(1);
    expect(options[0]).toHaveTextContent('Livros');
  });

  it('says so when nothing matches', async () => {
    const user = userEvent.setup();
    await openStart();

    await user.type(screen.getByRole('combobox', { name: d.start.searchLabel }), 'zzzz');
    expect(screen.getByTestId('topic-picker-empty')).toHaveTextContent(d.picker.noMatches);
  });
});

describe('Start screen — Continuar editando', () => {
  const recentTitles = () =>
    within(screen.getByTestId('recent-topics'))
      .getAllByRole('link')
      .map((link) => link.querySelector('span span')!.textContent);

  it('is absent when no topic was opened on this device', async () => {
    await openStart();
    expect(screen.queryByTestId('recent-topics')).not.toBeInTheDocument();
  });

  it('lists the topics opened through the shell, most recent first', async () => {
    for (const id of ['a', 'x', 'p']) {
      await renderTopicRoute(id, <div />);
      await screen.findByRole('heading', { level: 1 });
      cleanup();
    }
    expect(window.localStorage.getItem(RECENT_TOPICS_KEY)).toBe('["p","x","a"]');

    await openStart();
    expect(screen.getByRole('heading', { name: d.start.recentHeading })).toBeInTheDocument();
    expect(recentTitles()).toEqual(['Programa', 'Livros', 'A']);
    const links = within(screen.getByTestId('recent-topics')).getAllByRole('link');
    expect(links[1]).toHaveAttribute('href', '/admin/topics/x');
    expect(links[1]).toHaveTextContent('Biblioteca');
  });

  it('does not record an address that matches no topic', async () => {
    await renderTopicRoute('ghost', <div />);
    await screen.findByTestId('admin-topic-not-found');
    expect(window.localStorage.getItem(RECENT_TOPICS_KEY)).toBeNull();
  });

  it('does not show an id that is no longer in the list', async () => {
    window.localStorage.setItem(RECENT_TOPICS_KEY, JSON.stringify(['gone', 'b', 'also-gone', 'q']));
    await openStart();
    expect(recentTitles()).toEqual(['B', 'Biblioteca']);
  });

  it('is absent when every remembered id is gone', async () => {
    window.localStorage.setItem(RECENT_TOPICS_KEY, JSON.stringify(['gone']));
    await openStart();
    expect(screen.queryByTestId('recent-topics')).not.toBeInTheDocument();
  });

  it('is simply absent when storage is unavailable', async () => {
    window.localStorage.setItem(RECENT_TOPICS_KEY, JSON.stringify(['b']));
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    await openStart();
    expect(screen.queryByTestId('recent-topics')).not.toBeInTheDocument();
    expect(screen.getByTestId('root-topics')).toBeInTheDocument();
  });
});

describe('Start screen — Novo tópico raiz', () => {
  it('parity #2 — creates a root and opens it at its own address', async () => {
    const user = userEvent.setup();
    mocks.client.adminTopics.create.mockResolvedValue(topic('new-id', null, 'Seminários'));
    await openStart();

    await user.click(screen.getByRole('button', { name: d.newRootButton }));
    const dialog = screen.getByRole('dialog', { name: d.form.newRootTitle });
    await user.type(within(dialog).getByLabelText(d.form.titleLabel), 'Seminários');
    await user.click(within(dialog).getByRole('button', { name: d.form.createButton }));

    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith('/admin/topics/new-id'));
    expect(mocks.client.adminTopics.create).toHaveBeenCalledTimes(1);
    expect(mocks.client.adminTopics.create).toHaveBeenCalledWith({ title: 'Seminários', parentId: null });
  });

  it('keeps the dialog open with the reason when the create fails', async () => {
    const user = userEvent.setup();
    mocks.client.adminTopics.create.mockRejectedValue(new Error('nope'));
    await openStart();

    await user.click(screen.getByRole('button', { name: d.newRootButton }));
    const dialog = screen.getByRole('dialog', { name: d.form.newRootTitle });
    await user.type(within(dialog).getByLabelText(d.form.titleLabel), 'Seminários');
    await user.click(within(dialog).getByRole('button', { name: d.form.createButton }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('nope');
    expect(mocks.push).not.toHaveBeenCalled();
  });
});
