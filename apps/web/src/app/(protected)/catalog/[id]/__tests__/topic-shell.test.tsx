import { Suspense, type ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dictPt } from '@web/i18n/dict-pt';

let mockPathname = '/catalog/t1';

// Stable client reference — the provider's effect depends on `client`.
const mockClient = {
  topics: {
    getById: vi.fn(),
    list: vi.fn(),
    listProgress: vi.fn(),
    visit: vi.fn(),
    markVideoWatched: vi.fn(),
  },
  account: { getBadges: vi.fn() },
  comments: { listForTopic: vi.fn(), createForTopic: vi.fn(), toggleLike: vi.fn() },
  notes: new Proxy({}, { get: () => mockNotesCall }),
  submissions: new Proxy({}, { get: () => mockSubmissionsCall }),
};
const mockNotesCall = vi.fn();
const mockSubmissionsCall = vi.fn();

vi.mock('@web/context/auth-context', async () => {
  const actual = await vi.importActual('@web/context/auth-context');
  return {
    ...actual,
    useApiClient: () => mockClient,
    useAuthContext: () => ({ user: { id: 'me', name: 'Test User' } }),
  };
});
vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, scroll, ...props }: { href: string; children: ReactNode; scroll?: boolean; [key: string]: unknown }) => (
    <a href={href} data-scroll={String(scroll)} {...props}>
      {children}
    </a>
  ),
}));
// The notes panel has its own tests; here it only marks the tab's content.
vi.mock('@web/components/catalog/notes/NotesPanel', () => ({
  NotesPanel: ({ topicId }: { topicId: string }) => <div data-testid="notes-panel">{topicId}</div>,
}));

import CatalogTopicLayout from '../layout';
import CatalogTopicPage from '../page';
import CatalogTopicNotesPage from '../notes/page';
import CatalogTopicSubtopicsPage from '../subtopics/page';

const tabs = dictPt.catalog.topicTabs;
const redesign = dictPt.catalog.redesign;

function node(id: string, parentId: string | null, title: string) {
  return {
    id,
    parentId,
    title,
    content: '',
    status: 'published',
    archived: false,
    order: 0,
    estimatedMinutes: 0,
    tags: [],
    prerequisiteIds: [],
  };
}

const ROOT = node('root', null, 'Root');
const CHILD_A = node('c1', 't1', 'First child');
const CHILD_B = node('c2', 't1', 'Second child');

function setTopic(overrides: Record<string, unknown> = {}) {
  const topic = { ...node('t1', 'root', 'Kihon'), children: [], media: [], ...overrides };
  mockClient.topics.getById.mockResolvedValue(topic);
  mockClient.topics.list.mockResolvedValue([ROOT, topic, CHILD_A, CHILD_B]);
}

const params = Promise.resolve({ id: 't1' });

function shell(children: ReactNode) {
  return (
    <Suspense fallback={null}>
      <CatalogTopicLayout params={params}>{children}</CatalogTopicLayout>
    </Suspense>
  );
}

async function renderShell(children: ReactNode) {
  let utils!: ReturnType<typeof render>;
  await act(async () => {
    utils = render(shell(children));
  });
  await screen.findByRole('navigation', { name: tabs.navLabel });
  return utils;
}

function tabLabels() {
  return Array.from(
    screen.getByRole('navigation', { name: tabs.navLabel }).querySelectorAll('a'),
  ).map((a) => a.textContent);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockPathname = '/catalog/t1';
  setTopic();
  mockClient.topics.listProgress.mockResolvedValue([{ topicNodeId: 'c1', status: 'completed' }]);
  mockClient.account.getBadges.mockResolvedValue([]);
  mockClient.comments.listForTopic.mockResolvedValue([]);
});

describe('topic shell', () => {
  it('shows a leaf Lesson, Notes and Demonstrations, with one empty state when it has no text and no media', async () => {
    await renderShell(<CatalogTopicPage />);

    expect(tabLabels()).toEqual([tabs.lesson, tabs.notes, tabs.submissions]);
    expect(screen.getByRole('link', { name: tabs.lesson })).toHaveAttribute('aria-current', 'page');
    expect(screen.getAllByText(tabs.emptyLesson)).toHaveLength(1);
    // The demonstrations button is gone: the tab is the only link to that page.
    expect(document.querySelectorAll('a[href="/catalog/t1/submissions"]')).toHaveLength(1);
  });

  it('renders only the text of a leaf that has text and no media', async () => {
    setTopic({ content: 'Lesson body' });
    await renderShell(<CatalogTopicPage />);

    expect(screen.getByText('Lesson body')).toBeInTheDocument();
    expect(screen.queryByText(tabs.emptyLesson)).not.toBeInTheDocument();
    expect(screen.queryByText(dictPt.catalog.topicPage.mediaGalleryTitle)).not.toBeInTheDocument();
  });

  it('orders the Lesson tab as player, playlist, materials, text', async () => {
    const media = (id: string, originalName: string, type: string) => ({
      id,
      originalName,
      type,
      url: `https://example.com/${originalName}`,
      sizeBytes: 1024,
      status: 'ready',
      createdAt: '2026-10-01T00:00:00.000Z',
    });
    setTopic({
      content: 'Lesson body',
      media: [
        media('m1', 'handout.pdf', 'application/pdf'),
        media('m2', 'first.mp4', 'video/mp4'),
        media('m3', 'second.mp4', 'video/mp4'),
      ],
    });
    await renderShell(<CatalogTopicPage />);

    const lessonMedia = dictPt.catalog.lessonMedia;
    await waitFor(() => expect(document.querySelector('video')).toBeInTheDocument());
    const order = [
      document.querySelector('video') as Element,
      screen.getByText(lessonMedia.playlistTitle),
      screen.getByText(lessonMedia.materialsTitle),
      screen.getByText('Lesson body'),
    ];
    expect(document.querySelectorAll('video')).toHaveLength(1);
    for (let i = 1; i < order.length; i += 1) {
      expect(
        order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  it('shows a mixed topic Subtopics as its last tab and opens it on Lesson', async () => {
    setTopic({ content: 'Lesson body', children: [CHILD_A, CHILD_B] });
    await renderShell(<CatalogTopicPage />);

    expect(tabLabels()).toEqual([tabs.lesson, tabs.notes, tabs.submissions, tabs.subtopics]);
    expect(screen.getByRole('link', { name: tabs.lesson })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('Lesson body')).toBeInTheDocument();
    expect(screen.queryByText('First child')).not.toBeInTheDocument();
  });

  it('opens a container topic on Subtopics, in place, with no Lesson tab', async () => {
    setTopic({ children: [CHILD_A, CHILD_B] });
    await renderShell(<CatalogTopicPage />);

    expect(tabLabels()).toEqual([tabs.notes, tabs.submissions, tabs.subtopics]);
    expect(screen.getByRole('link', { name: tabs.subtopics })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('First child')).toBeInTheDocument();
    expect(screen.getByText('Second child')).toBeInTheDocument();
    expect(screen.getByText(dictPt.catalog.subtopicCard.statusCompleted)).toBeInTheDocument();
    expect(screen.queryByText(tabs.emptyLesson)).not.toBeInTheDocument();
  });

  it('renders the subtopic grid on /subtopics', async () => {
    mockPathname = '/catalog/t1/subtopics';
    setTopic({ content: 'Lesson body', children: [CHILD_A] });
    await renderShell(<CatalogTopicSubtopicsPage />);

    expect(screen.getByRole('link', { name: tabs.subtopics })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('First child')).toBeInTheDocument();
    expect(screen.queryByText('Lesson body')).not.toBeInTheDocument();
  });

  it('requests neither notes nor submissions when opening the topic', async () => {
    await renderShell(<CatalogTopicPage />);
    await screen.findByPlaceholderText(redesign.discussionPlaceholder);

    expect(mockClient.topics.getById).toHaveBeenCalledTimes(1);
    expect(mockNotesCall).not.toHaveBeenCalled();
    expect(mockSubmissionsCall).not.toHaveBeenCalled();
  });

  it('keeps the composer text across a tab change and loads the topic once', async () => {
    const { rerender } = await renderShell(<CatalogTopicPage />);

    const composer = await screen.findByPlaceholderText(redesign.discussionPlaceholder);
    fireEvent.change(composer, { target: { value: 'half-written comment' } });

    mockPathname = '/catalog/t1/notes';
    await act(async () => {
      rerender(shell(<CatalogTopicNotesPage />));
    });

    expect(screen.getByTestId('notes-panel')).toHaveTextContent('t1');
    expect(screen.getByRole('link', { name: tabs.notes })).toHaveAttribute('aria-current', 'page');
    // Same element, same text: the discussion block was not remounted.
    expect(screen.getByPlaceholderText(redesign.discussionPlaceholder)).toBe(composer);
    expect(composer).toHaveValue('half-written comment');
    expect(mockClient.topics.getById).toHaveBeenCalledTimes(1);
    expect(mockClient.comments.listForTopic).toHaveBeenCalledTimes(1);
  });

  it('shows a root topic neither Notes nor the discussion', async () => {
    const root = { ...node('t1', null, 'Root topic'), children: [CHILD_A], media: [] };
    mockClient.topics.getById.mockResolvedValue(root);
    mockClient.topics.list.mockResolvedValue([root, CHILD_A]);
    await renderShell(<CatalogTopicPage />);

    expect(tabLabels()).toEqual([tabs.submissions, tabs.subtopics]);
    expect(screen.queryByPlaceholderText(redesign.discussionPlaceholder)).not.toBeInTheDocument();
    expect(mockClient.comments.listForTopic).not.toHaveBeenCalled();
  });

  it('renders the not-found state, and no tab, when the topic cannot be read', async () => {
    mockClient.topics.getById.mockRejectedValue('nope');
    await act(async () => {
      render(shell(<CatalogTopicPage />));
    });

    expect(await screen.findByText(dictPt.catalog.topicPage.errorNotFound)).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: tabs.navLabel })).not.toBeInTheDocument();
  });
});
