/**
 * `/admin/topics/{id}/media` — the *Mídia* tab: the list is requested when the
 * tab opens (and never by *Conteúdo*), reloaded after an upload, a delete and
 * a move, and a failed request is shown with a way to retry. `MediaUploader`
 * and `MediaList` are mounted as they are; here they are stand-ins that expose
 * the callbacks the tab hands them.
 */
import type { ReactNode } from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dictPt } from '@web/i18n/dict-pt';

const mocks = vi.hoisted(() => ({
  client: {
    adminTopics: { list: vi.fn(), update: vi.fn() },
    adminTags: { list: vi.fn() },
    adminMedia: { list: vi.fn() },
  },
  pathname: '/admin/topics/kyu9/media',
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => mocks.pathname,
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

vi.mock('@web/components/admin/use-topic-media-target', () => ({
  useTopicMediaTarget: (topicId: string) => ({ topicId }),
}));
vi.mock('@web/components/admin/MediaUploader', () => ({
  MediaUploader: ({ target, onUploadComplete }: { target: { topicId: string }; onUploadComplete: () => void }) => (
    <button type="button" data-testid="uploader" data-topic={target.topicId} onClick={onUploadComplete}>
      upload
    </button>
  ),
}));
vi.mock('@web/components/admin/MediaList', () => ({
  MediaList: (props: {
    topicId: string;
    media: { id: string; originalName: string }[];
    topics: unknown[];
    onMediaDeleted: () => void;
    onMediaMoved: (title: string) => void;
  }) => (
    <div data-testid="media-list" data-topic={props.topicId} data-topics={props.topics.length}>
      {props.media.map((m) => <span key={m.id}>{m.originalName}</span>)}
      <button type="button" onClick={props.onMediaDeleted}>delete</button>
      <button type="button" onClick={() => props.onMediaMoved('8º Kyu')}>move</button>
    </div>
  ),
}));

import AdminTopicContentPage from '../../page';
import { NODES, renderTopicRoute } from '../../__tests__/fixtures';
import AdminTopicMediaPage from '../page';

const d = dictPt.admin.topics;
const MEDIA = [{ id: 'm1', originalName: 'kata.mp4' }, { id: 'm2', originalName: 'apostila.pdf' }];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.pathname = '/admin/topics/kyu9/media';
  mocks.client.adminTopics.list.mockResolvedValue(NODES);
  mocks.client.adminTags.list.mockResolvedValue([]);
  mocks.client.adminMedia.list.mockResolvedValue(MEDIA);
});

describe('Mídia tab', () => {
  it('parity #17 — opens on its tab, with the uploader and the list for this topic', async () => {
    await renderTopicRoute('kyu9', <AdminTopicMediaPage />);

    const list = await screen.findByTestId('media-list');
    expect(list).toHaveAttribute('data-topic', 'kyu9');
    expect(list).toHaveAttribute('data-topics', String(NODES.length));
    expect(within(list).getByText('kata.mp4')).toBeInTheDocument();
    expect(screen.getByTestId('uploader')).toHaveAttribute('data-topic', 'kyu9');

    const tabs = screen.getByRole('navigation', { name: d.tabs.navLabel });
    expect(within(tabs).getByRole('link', { name: d.tabs.media })).toHaveAttribute('aria-current', 'page');
    expect(within(tabs).getByRole('link', { name: d.tabs.content })).not.toHaveAttribute('aria-current');
  });

  it('issues one media list request for the topic when the tab opens', async () => {
    await renderTopicRoute('kyu9', <AdminTopicMediaPage />);

    await screen.findByTestId('media-list');
    expect(mocks.client.adminMedia.list).toHaveBeenCalledTimes(1);
    expect(mocks.client.adminMedia.list).toHaveBeenCalledWith('kyu9');
    expect(mocks.client.adminTopics.list).toHaveBeenCalledTimes(1);
  });

  it('issues no media list request from Conteúdo', async () => {
    mocks.pathname = '/admin/topics/kyu9';
    await renderTopicRoute('kyu9', <AdminTopicContentPage />);

    await screen.findByLabelText(d.detail.titleLabel);
    expect(mocks.client.adminMedia.list).not.toHaveBeenCalled();
  });

  it('parity #17 · parity #22 — reloads the list after an upload and after a delete', async () => {
    const user = userEvent.setup();
    await renderTopicRoute('kyu9', <AdminTopicMediaPage />);
    await screen.findByTestId('media-list');

    await user.click(screen.getByTestId('uploader'));
    await waitFor(() => expect(mocks.client.adminMedia.list).toHaveBeenCalledTimes(2));

    await user.click(await screen.findByRole('button', { name: 'delete' }));
    await waitFor(() => expect(mocks.client.adminMedia.list).toHaveBeenCalledTimes(3));
    expect(mocks.client.adminMedia.list).toHaveBeenLastCalledWith('kyu9');
  });

  it('parity #21 — confirms a move to another topic and reloads', async () => {
    const user = userEvent.setup();
    await renderTopicRoute('kyu9', <AdminTopicMediaPage />);
    await screen.findByTestId('media-list');
    mocks.client.adminMedia.list.mockResolvedValue([MEDIA[1]]);

    await user.click(screen.getByRole('button', { name: 'move' }));

    expect(await screen.findByText(d.media.move.moved('8º Kyu'))).toBeInTheDocument();
    await waitFor(() => expect(mocks.client.adminMedia.list).toHaveBeenCalledTimes(2));
    const list = await screen.findByTestId('media-list');
    expect(within(list).queryByText('kata.mp4')).toBeNull();
  });

  it('shows a failed request with a retry, and never an empty list in its place', async () => {
    const user = userEvent.setup();
    mocks.client.adminMedia.list.mockRejectedValueOnce(new Error('boom'));
    await renderTopicRoute('kyu9', <AdminTopicMediaPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent(d.toast.failedLoadMedia);
    expect(screen.queryByTestId('media-list')).toBeNull();
    // The uploader stays usable.
    expect(screen.getByTestId('uploader')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: d.media.retry }));

    expect(await screen.findByTestId('media-list')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
