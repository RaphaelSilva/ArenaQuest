/**
 * The old tree page and the per-topic pages live side by side: every tree row
 * links to `/admin/topics/{id}` without selecting the row.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DictProvider } from '@web/context/dict-context';
import { dictPt } from '@web/i18n/dict-pt';
import type { TopicNode } from '@web/lib/admin-topics-api';

const client = vi.hoisted(() => ({
  adminTopics: { list: vi.fn(), create: vi.fn(), update: vi.fn(), move: vi.fn(), archive: vi.fn() },
  adminTags: { list: vi.fn() },
  adminMedia: { list: vi.fn(), getPresignedUrl: vi.fn(), finalize: vi.fn(), delete: vi.fn() },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));
vi.mock('@web/hooks/use-auth', () => ({
  useAuth: () => ({ isLoading: false }),
  useHasRole: () => true,
}));
vi.mock('@web/context/auth-context', async () => {
  const actual = await vi.importActual('@web/context/auth-context');
  return { ...actual, useApiClient: () => client };
});

import AdminTopicsPage from '@web/app/(protected)/admin/topics/page';

const d = dictPt.admin.topics;

const TOPIC: TopicNode = {
  id: 'topic-1',
  parentId: null,
  title: 'Kata',
  content: '',
  status: 'draft',
  visibility: 'restricted',
  archived: false,
  order: 0,
  estimatedMinutes: 0,
  tags: [],
  prerequisiteIds: [],
};

describe('topic tree row — link to the topic page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    client.adminTopics.list.mockResolvedValue([TOPIC]);
    client.adminMedia.list.mockResolvedValue([]);
  });

  it('links each row to /admin/topics/{id} and does not select the row', async () => {
    render(
      <DictProvider value={dictPt}>
        <AdminTopicsPage />
      </DictProvider>,
    );

    const link = await screen.findByRole('link', { name: d.openTopicPageLabel('Kata') });
    expect(link).toHaveAttribute('href', '/admin/topics/topic-1');
    expect(link).toHaveTextContent(d.openTopicPage);

    link.addEventListener('click', (e) => e.preventDefault()); // jsdom does not implement navigation
    fireEvent.click(link);
    // Still the placeholder: following the link did not open the detail pane.
    expect(screen.getByText(d.selectToEdit)).toBeInTheDocument();
    expect(client.adminMedia.list).not.toHaveBeenCalled();
  });
});
