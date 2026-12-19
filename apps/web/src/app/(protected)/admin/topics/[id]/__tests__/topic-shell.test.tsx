/**
 * `/admin/topics/{id}` — the shell: path, title and status, the tab bar, the
 * sibling list, the not-found state, the access rule and the single list request.
 */
import type { ReactNode } from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dictPt } from '@web/i18n/dict-pt';

const mocks = vi.hoisted(() => ({
  client: {
    adminTopics: { list: vi.fn(), update: vi.fn() },
    adminTags: { list: vi.fn() },
  },
  replace: vi.fn(),
  auth: { isLoading: false, canAccess: true },
  pathname: '/admin/topics/kyu9',
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mocks.replace, push: vi.fn() }),
  usePathname: () => mocks.pathname,
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode; [key: string]: unknown }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));
vi.mock('@web/hooks/use-auth', () => ({
  useAuth: () => ({ isLoading: mocks.auth.isLoading }),
  useHasRole: () => mocks.auth.canAccess,
}));
vi.mock('@web/context/auth-context', async () => {
  const actual = await vi.importActual('@web/context/auth-context');
  return { ...actual, useApiClient: () => mocks.client };
});

import AdminTopicContentPage from '../page';
import { KYU9, NODES, renderTopicRoute } from './fixtures';

const d = dictPt.admin.topics;

function hrefs(container: HTMLElement) {
  return Array.from(container.querySelectorAll('a')).map((a) => [a.textContent, a.getAttribute('href')]);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth = { isLoading: false, canAccess: true };
  mocks.pathname = '/admin/topics/kyu9';
  mocks.client.adminTopics.list.mockResolvedValue(NODES);
  mocks.client.adminTags.list.mockResolvedValue([]);
});

describe('admin topic shell', () => {
  it('parity #1 — shows the path with a link per segment, the title and the status', async () => {
    await renderTopicRoute('kyu9', <AdminTopicContentPage />);

    const path = await screen.findByRole('navigation', { name: d.shell.pathLabel });
    expect(hrefs(within(path).getByTestId('topic-path-segments'))).toEqual([
      [d.shell.pathRoot, '/admin/topics'],
      ['Programa', '/admin/topics/root'],
    ]);
    expect(within(path).getByText('9º Kyu')).toHaveAttribute('aria-current', 'page');
    // Under 640 px the path is one back link to the parent.
    const back = within(path).getByTestId('topic-path-back');
    expect(back).toHaveAttribute('href', '/admin/topics/root');
    expect(back).toHaveTextContent(d.shell.backTo('Programa'));

    expect(screen.getByRole('heading', { level: 1, name: '9º Kyu' })).toBeInTheDocument();
    expect(screen.getByText(d.detail.statusPublished)).toBeInTheDocument();
  });

  it('lists the four tabs in their fixed order, Conteúdo active at the base address, with 44 px targets', async () => {
    await renderTopicRoute('kyu9', <AdminTopicContentPage />);

    const tabs = await screen.findByRole('navigation', { name: d.tabs.navLabel });
    expect(hrefs(tabs)).toEqual([
      [d.tabs.content, '/admin/topics/kyu9'],
      [d.tabs.media, '/admin/topics/kyu9/media'],
      [d.tabs.subtopics, '/admin/topics/kyu9/subtopics'],
      [d.tabs.settings, '/admin/topics/kyu9/settings'],
    ]);
    const link = within(tabs).getByRole('link', { name: d.tabs.content });
    expect(link).toHaveAttribute('aria-current', 'page');
    expect(link.className).toContain('min-h-11');
  });

  it('opens Conteúdo for a topic with children and no content', async () => {
    mocks.client.adminTopics.list.mockResolvedValue(
      NODES.map((n) => (n.id === 'kyu9' ? { ...KYU9, content: '' } : n)),
    );
    await renderTopicRoute('kyu9', <AdminTopicContentPage />);

    expect(await screen.findByLabelText(d.detail.titleLabel)).toHaveValue('9º Kyu');
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it('parity #1 — lists the siblings in order, marks the current one and links up to the parent', async () => {
    await renderTopicRoute('kyu9', <AdminTopicContentPage />);

    const list = await screen.findByRole('navigation', { name: d.shell.siblingsIn('Programa') });
    expect(hrefs(list)).toEqual([
      [`↑${d.shell.upTo('Programa')}`, '/admin/topics/root'],
      ['9º Kyu', '/admin/topics/kyu9'],
      ['8º Kyu', '/admin/topics/kyu8'],
    ]);
    expect(within(list).getByRole('link', { name: '9º Kyu' })).toHaveAttribute('aria-current', 'page');
    expect(within(list).getByRole('link', { name: '8º Kyu' })).not.toHaveAttribute('aria-current');
  });

  it('lists the other roots for a root, with no link up and a back link to the start screen', async () => {
    mocks.pathname = '/admin/topics/root';
    await renderTopicRoute('root', <AdminTopicContentPage />);

    const list = await screen.findByRole('navigation', { name: d.shell.siblingsRoots });
    expect(hrefs(list)).toEqual([
      ['Programa', '/admin/topics/root'],
      ['Biblioteca', '/admin/topics/root2'],
    ]);
    const back = screen.getByTestId('topic-path-back');
    expect(back).toHaveAttribute('href', '/admin/topics');
    expect(back).toHaveTextContent(d.shell.backTo(d.shell.pathRoot));
  });

  it('shows the not-found state with a link to the start screen for an unknown id', async () => {
    await renderTopicRoute('made-up', <AdminTopicContentPage />);

    expect(await screen.findByRole('heading', { name: d.notFound.title })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: d.notFound.backLink })).toHaveAttribute('href', '/admin/topics');
    expect(screen.queryByLabelText(d.detail.titleLabel)).not.toBeInTheDocument();
  });

  it('shows the load failure with the way back when the list request fails', async () => {
    mocks.client.adminTopics.list.mockRejectedValue(new Error('boom'));
    await renderTopicRoute('kyu9', <AdminTopicContentPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent(d.errorLoading);
    expect(screen.getByRole('link', { name: d.notFound.backLink })).toHaveAttribute('href', '/admin/topics');
  });

  it('sends any other role to the dashboard without requesting the list', async () => {
    mocks.auth.canAccess = false;
    await renderTopicRoute('kyu9', <AdminTopicContentPage />);

    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/dashboard'));
    expect(mocks.client.adminTopics.list).not.toHaveBeenCalled();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('issues exactly one GET /admin/topics to open the shell', async () => {
    await renderTopicRoute('kyu9', <AdminTopicContentPage />);

    await screen.findByLabelText(d.detail.titleLabel);
    await screen.findByRole('navigation', { name: d.shell.siblingsIn('Programa') });
    expect(mocks.client.adminTopics.list).toHaveBeenCalledTimes(1);
  });
});
