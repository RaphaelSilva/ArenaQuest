import type { ReactNode } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dictPt } from '@web/i18n/dict-pt';
import type { TopicPageData, TopicPageState } from '@web/context/topic-page-context';
import { SubmissionsApiError } from '@web/lib/submissions-api';
import { summary, view } from './fixtures';

const mockClient = {
  // Present only to prove the tab never asks for the topic: the shell already holds it.
  topics: { getById: vi.fn() },
  submissions: { summary: vi.fn(), listMine: vi.fn(), listClass: vi.fn(), listAll: vi.fn(), getOne: vi.fn() },
};

const mockReplace = vi.fn();
let mockSearch = new URLSearchParams();
let mockStaff = false;

// The topic shell's context: the tab reads the topic from it and never fetches it.
let mockShell: TopicPageState = { status: 'ready', data: { topicId: 't1' } as TopicPageData };

vi.mock('@web/context/auth-context', async () => {
  const actual = await vi.importActual('@web/context/auth-context');
  return { ...actual, useApiClient: () => mockClient };
});
vi.mock('@web/hooks/use-auth', () => ({ useHasRole: () => mockStaff }));
vi.mock('@web/context/topic-page-context', () => ({
  useTopicPageState: () => mockShell,
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => mockSearch,
  useRouter: () => ({ replace: mockReplace }),
  usePathname: () => '/catalog/t1/submissions',
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode; [key: string]: unknown }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import { SubmissionsPage } from '../SubmissionsPage';

const t = dictPt.submissions;

function segments() {
  return within(screen.getByRole('group', { name: t.tabs.label })).getAllByRole('button');
}

describe('SubmissionsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearch = new URLSearchParams();
    mockStaff = false;
    mockShell = { status: 'ready', data: { topicId: 't1' } as TopicPageData };
    mockClient.submissions.listMine.mockResolvedValue({ data: [], nextCursor: null });
    mockClient.submissions.listClass.mockResolvedValue({ data: [], nextCursor: null });
    mockClient.submissions.listAll.mockResolvedValue({ data: [], nextCursor: null });
  });

  it('shows Mine and Class segments, the quota line and the Mine list by default', async () => {
    mockClient.submissions.summary.mockResolvedValue(summary());
    render(<SubmissionsPage />);

    const mine = await screen.findByRole('button', { name: t.tabs.mine });
    expect(mine).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: t.tabs.class })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t.tabs.all })).not.toBeInTheDocument();
    expect(screen.getByText(t.quota.line(3, 10, '420 MB', '1 GB'))).toBeInTheDocument();
    expect(segments().map((b) => b.textContent)).toEqual([t.tabs.mine, t.tabs.class]);
    expect(screen.getByRole('button', { name: t.tabs.class })).toHaveAttribute('aria-pressed', 'false');
    expect(await screen.findByText(t.list.empty)).toBeInTheDocument();
  });

  it('drives the active tab through ?tab=', async () => {
    mockClient.submissions.summary.mockResolvedValue(summary());
    mockSearch = new URLSearchParams('tab=class');
    render(<SubmissionsPage />);

    expect(await screen.findByRole('button', { name: t.tabs.class })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: t.tabs.mine }));
    expect(mockReplace).toHaveBeenCalledWith('/catalog/t1/submissions?tab=mine', { scroll: false });
  });

  it('hides the Class tab when sharing is off, even when ?tab=class asks for it', async () => {
    mockClient.submissions.summary.mockResolvedValue(summary({ sharingEnabled: false }));
    mockSearch = new URLSearchParams('tab=class');
    render(<SubmissionsPage />);

    expect(await screen.findByRole('button', { name: t.tabs.mine })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: t.tabs.class })).not.toBeInTheDocument();
  });

  it('gives staff All (default) and Mine, never Class, with no upload button on All', async () => {
    mockStaff = true;
    mockClient.submissions.summary.mockResolvedValue(summary({ totalCount: 4 }));
    render(<SubmissionsPage />);

    expect(await screen.findByRole('button', { name: t.tabs.all })).toHaveAttribute('aria-pressed', 'true');
    expect(segments().map((tab) => tab.textContent)).toEqual([t.tabs.all, t.tabs.mine]);
    expect(screen.queryByRole('button', { name: t.tabs.class })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t.upload.open })).not.toBeInTheDocument();
  });

  it('is a segmented control, not a second tab bar, under the shell’s single title', async () => {
    mockClient.submissions.summary.mockResolvedValue(summary());
    render(<SubmissionsPage />);

    await screen.findByRole('group', { name: t.tabs.label });
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('reads the topic from the shell and never fetches it again', async () => {
    mockClient.submissions.summary.mockResolvedValue(summary());
    render(<SubmissionsPage />);

    await screen.findByRole('group', { name: t.tabs.label });
    expect(mockClient.topics.getById).not.toHaveBeenCalled();
    expect(mockClient.submissions.summary).toHaveBeenCalledWith('t1');
  });

  it.each<[string, TopicPageState]>([
    ['loading', { status: 'loading' }],
    ['not found', { status: 'error', message: 'Topic not found' }],
  ])('renders and requests nothing while the shell is %s', (_label, shell) => {
    mockShell = shell;
    mockClient.submissions.summary.mockResolvedValue(summary());
    const { container } = render(<SubmissionsPage submissionId="s1" />);

    expect(container).toBeEmptyDOMElement();
    expect(mockClient.submissions.summary).not.toHaveBeenCalled();
    expect(mockClient.submissions.getOne).not.toHaveBeenCalled();
  });

  it('shows the not-found message when the summary answers 404', async () => {
    mockClient.submissions.summary.mockRejectedValue(new SubmissionsApiError('NotFound', 404, 'Not found.'));
    render(<SubmissionsPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent(t.page.notFound);
  });

  it('shows the load error when the summary fails for another reason', async () => {
    mockClient.submissions.summary.mockRejectedValue(new Error('boom'));
    render(<SubmissionsPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent(t.page.loadError);
  });
});

describe('SubmissionsPage direct link', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearch = new URLSearchParams();
    mockStaff = false;
    mockShell = { status: 'ready', data: { topicId: 't1' } as TopicPageData };
    mockClient.submissions.summary.mockResolvedValue(summary());
    mockClient.submissions.listMine.mockResolvedValue({ data: [], nextCursor: null });
    mockClient.submissions.listClass.mockResolvedValue({ data: [], nextCursor: null });
  });

  it('opens the viewer on the linked submission, over the Class tab for a classmate’s', async () => {
    mockClient.submissions.getOne.mockResolvedValue(
      view({ id: 's9', title: 'Kata da Ana', authorName: 'Ana', isMine: false, visibility: 'shared' }),
    );
    render(<SubmissionsPage submissionId="s9" />);

    const dialog = await screen.findByRole('dialog', { name: t.viewer.label('Kata da Ana') });
    expect(dialog).toHaveTextContent(t.viewer.by('Ana'));
    expect(mockClient.submissions.getOne).toHaveBeenCalledWith('t1', 's9');
    expect(screen.getByRole('button', { name: t.tabs.class })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: t.viewer.close }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders the not-found state, and no page, when the API answers 404 for the submission', async () => {
    mockClient.submissions.getOne.mockRejectedValue(new SubmissionsApiError('NotFound', 404, 'Not found.'));
    render(<SubmissionsPage submissionId="hidden" />);

    expect(await screen.findByRole('alert')).toHaveTextContent(t.page.notFound);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: t.tabs.label })).not.toBeInTheDocument();
  });

  it('switches tabs back onto the page’s own path from a direct link', async () => {
    mockClient.submissions.getOne.mockResolvedValue(view({ id: 's1', isMine: true }));
    render(<SubmissionsPage submissionId="s1" />);

    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: t.viewer.close }));
    fireEvent.click(screen.getByRole('button', { name: t.tabs.class }));
    expect(mockReplace).toHaveBeenCalledWith('/catalog/t1/submissions?tab=class', { scroll: false });
  });
});
