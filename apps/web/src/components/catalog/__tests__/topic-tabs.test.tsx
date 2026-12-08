import type { ReactNode } from 'react';
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dictPt } from '@web/i18n/dict-pt';
import type { TopicPageData } from '@web/context/topic-page-context';
import type { TopicWithMedia } from '@web/lib/topics-api';

let mockPathname = '/catalog/t1';
let mockTopic: TopicWithMedia;

vi.mock('next/navigation', () => ({ usePathname: () => mockPathname }));
vi.mock('next/link', () => ({
  default: ({ href, children, scroll, ...props }: { href: string; children: ReactNode; scroll?: boolean; [key: string]: unknown }) => (
    <a href={href} data-scroll={String(scroll)} {...props}>
      {children}
    </a>
  ),
}));
vi.mock('@web/context/topic-page-context', () => ({
  useTopicPage: () => ({ topicId: mockTopic.id, topic: mockTopic }) as unknown as TopicPageData,
}));

import {
  TopicTabs,
  activeTopicTab,
  defaultTopicTab,
  topicTabHref,
  topicTabsFor,
} from '../TopicTabs';

const t = dictPt.catalog.topicTabs;

function topic(overrides: Record<string, unknown> = {}): TopicWithMedia {
  return {
    id: 't1',
    parentId: 'root',
    title: 'Kihon',
    content: '',
    children: [],
    media: [],
    ...overrides,
  } as unknown as TopicWithMedia;
}

const child = { id: 'c1', parentId: 't1', title: 'Child' };
const readyVideo = { id: 'm1', type: 'video/mp4', status: 'ready' };
const pendingVideo = { id: 'm2', type: 'video/mp4', status: 'pending' };

describe('topicTabsFor', () => {
  it('gives a leaf Lesson, Notes and Demonstrations and no Subtopics, even when empty', () => {
    expect(topicTabsFor(topic())).toEqual(['lesson', 'notes', 'submissions']);
    expect(topicTabsFor(topic({ content: '# Text' }))).toEqual(['lesson', 'notes', 'submissions']);
  });

  it('gives a mixed topic every tab, Subtopics last', () => {
    expect(topicTabsFor(topic({ content: '# Text', children: [child] }))).toEqual([
      'lesson',
      'notes',
      'submissions',
      'subtopics',
    ]);
    expect(topicTabsFor(topic({ media: [readyVideo], children: [child] }))).toEqual([
      'lesson',
      'notes',
      'submissions',
      'subtopics',
    ]);
  });

  it('gives a container topic no Lesson tab', () => {
    expect(topicTabsFor(topic({ children: [child] }))).toEqual(['notes', 'submissions', 'subtopics']);
    // Whitespace-only text and a media that is not ready are not lesson content.
    expect(topicTabsFor(topic({ content: '   ', media: [pendingVideo], children: [child] }))).toEqual([
      'notes',
      'submissions',
      'subtopics',
    ]);
  });

  it('gives a root topic no Notes tab', () => {
    expect(topicTabsFor(topic({ parentId: null, children: [child] }))).toEqual(['submissions', 'subtopics']);
    expect(topicTabsFor(topic({ parentId: null }))).toEqual(['lesson', 'submissions']);
  });
});

describe('the first-tab rule', () => {
  it('opens a leaf and a mixed topic on Lesson and a container topic on Subtopics', () => {
    expect(defaultTopicTab(topic())).toBe('lesson');
    expect(defaultTopicTab(topic({ content: 'x', children: [child] }))).toBe('lesson');
    expect(defaultTopicTab(topic({ children: [child] }))).toBe('subtopics');
  });

  it('resolves the active tab from the address', () => {
    expect(activeTopicTab('/catalog/t1', 't1', 'lesson')).toBe('lesson');
    expect(activeTopicTab('/catalog/t1', 't1', 'subtopics')).toBe('subtopics');
    expect(activeTopicTab('/catalog/t1/notes', 't1', 'lesson')).toBe('notes');
    expect(activeTopicTab('/catalog/t1/subtopics', 't1', 'lesson')).toBe('subtopics');
    expect(activeTopicTab('/catalog/t1/submissions', 't1', 'lesson')).toBe('submissions');
    expect(activeTopicTab('/catalog/t1/submissions/s9', 't1', 'lesson')).toBe('submissions');
    expect(activeTopicTab(null, 't1', 'lesson')).toBe('lesson');
  });

  it('keeps the existing addresses', () => {
    expect(topicTabHref('t1', 'lesson')).toBe('/catalog/t1');
    expect(topicTabHref('t1', 'notes')).toBe('/catalog/t1/notes');
    expect(topicTabHref('t1', 'submissions')).toBe('/catalog/t1/submissions');
    expect(topicTabHref('t1', 'subtopics')).toBe('/catalog/t1/subtopics');
  });
});

describe('TopicTabs', () => {
  beforeEach(() => {
    mockPathname = '/catalog/t1';
    mockTopic = topic({ content: '# Text', children: [child] });
  });

  function links() {
    const nav = screen.getByRole('navigation', { name: t.navLabel });
    return within(nav).getAllByRole('link');
  }

  it('renders route links in a nav, not a tablist, with plain labels', () => {
    render(<TopicTabs />);

    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(links().map((a) => a.textContent)).toEqual([t.lesson, t.notes, t.submissions, t.subtopics]);
    expect(links().map((a) => a.getAttribute('href'))).toEqual([
      '/catalog/t1',
      '/catalog/t1/notes',
      '/catalog/t1/submissions',
      '/catalog/t1/subtopics',
    ]);
    // Tab navigation must not scroll the page to the top.
    for (const a of links()) expect(a).toHaveAttribute('data-scroll', 'false');
  });

  it('marks only the active tab with aria-current', () => {
    mockPathname = '/catalog/t1/notes';
    render(<TopicTabs />);

    expect(screen.getByRole('link', { name: t.notes })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: t.lesson })).not.toHaveAttribute('aria-current');
  });

  it('marks Demonstrations active on a submission direct link', () => {
    mockPathname = '/catalog/t1/submissions/s9';
    render(<TopicTabs />);
    expect(screen.getByRole('link', { name: t.submissions })).toHaveAttribute('aria-current', 'page');
  });

  it('marks Subtopics active on the address of a container topic', () => {
    mockTopic = topic({ children: [child] });
    render(<TopicTabs />);

    expect(screen.queryByRole('link', { name: t.lesson })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: t.subtopics })).toHaveAttribute('aria-current', 'page');
  });
});
