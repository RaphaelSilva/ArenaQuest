'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useDict } from '@web/context/dict-context';
import { useTopicPage } from '@web/context/topic-page-context';
import type { TopicWithMedia } from '@web/lib/topics-api';

export type TopicTabKey = 'lesson' | 'notes' | 'submissions' | 'subtopics';

/** The media a student can actually open. */
export function readyMediaOf(topic: Pick<TopicWithMedia, 'media'>): TopicWithMedia['media'] {
  return (topic.media ?? []).filter((m) => m.status === 'ready');
}

/** Whether the topic has anything to show in *Lesson*: text or a ready media. */
export function hasLessonContent(topic: Pick<TopicWithMedia, 'content' | 'media'>): boolean {
  return Boolean(topic.content?.trim()) || readyMediaOf(topic).length > 0;
}

/**
 * The tabs a topic gets, in their fixed order (RFC 0028 §2): *Lesson* when the
 * topic has text or a ready media or has no subtopics (so a leaf always has
 * it); *Notes* when the topic is not a root; *Demonstrations* always;
 * *Subtopics* last and only when the topic has subtopics.
 */
export function topicTabsFor(
  topic: Pick<TopicWithMedia, 'content' | 'media' | 'children' | 'parentId'>,
): TopicTabKey[] {
  const hasSubtopics = topic.children.length > 0;
  const tabs: TopicTabKey[] = [];
  if (hasLessonContent(topic) || !hasSubtopics) tabs.push('lesson');
  if (topic.parentId !== null) tabs.push('notes');
  tabs.push('submissions');
  if (hasSubtopics) tabs.push('subtopics');
  return tabs;
}

/**
 * The tab `/catalog/{id}` renders in place: *Lesson*, or *Subtopics* on a
 * container topic (subtopics, no text, no media), which has no *Lesson* tab.
 */
export function defaultTopicTab(
  topic: Pick<TopicWithMedia, 'content' | 'media' | 'children' | 'parentId'>,
): TopicTabKey {
  return topicTabsFor(topic).includes('lesson') ? 'lesson' : 'subtopics';
}

/** The address of a tab. *Lesson* is the topic's own address. */
export function topicTabHref(topicId: string, tab: TopicTabKey): string {
  const base = `/catalog/${topicId}`;
  return tab === 'lesson' ? base : `${base}/${tab}`;
}

/** The tab an address shows; any `/submissions…` path is *Demonstrations*. */
export function activeTopicTab(
  pathname: string | null,
  topicId: string,
  fallback: TopicTabKey,
): TopicTabKey {
  const base = `/catalog/${topicId}`;
  const rest = pathname && pathname.startsWith(base) ? pathname.slice(base.length) : '';
  const segment = rest.split('/').filter(Boolean)[0];
  if (segment === 'notes' || segment === 'submissions' || segment === 'subtopics') return segment;
  return fallback;
}

/**
 * The topic page's tab bar. The tabs are addresses, so this is a `<nav>` of
 * links with `aria-current="page"` on the active one — not an ARIA tablist.
 * It is sticky inside the catalog's scroll area and scrolls sideways, keeping
 * the active tab in view, when the labels do not fit.
 */
export function TopicTabs() {
  const dict = useDict();
  const { topicId, topic } = useTopicPage();
  const pathname = usePathname();
  const navRef = useRef<HTMLElement | null>(null);
  const activeRef = useRef<HTMLAnchorElement | null>(null);

  const tabs = topicTabsFor(topic);
  const active = activeTopicTab(pathname, topicId, defaultTopicTab(topic));

  const labels: Record<TopicTabKey, string> = {
    lesson: dict.catalog.topicTabs.lesson,
    notes: dict.catalog.topicTabs.notes,
    submissions: dict.catalog.topicTabs.submissions,
    subtopics: dict.catalog.topicTabs.subtopics,
  };

  // Keep the active tab inside the bar's horizontal scroll area. Only the bar
  // scrolls: `scrollIntoView` could also move the page vertically.
  useEffect(() => {
    const nav = navRef.current;
    const link = activeRef.current;
    if (!nav || !link) return;
    const left = link.offsetLeft;
    const right = left + link.offsetWidth;
    if (left < nav.scrollLeft) {
      nav.scrollLeft = left;
    } else if (right > nav.scrollLeft + nav.clientWidth) {
      nav.scrollLeft = right - nav.clientWidth;
    }
  }, [active]);

  return (
    <nav
      ref={navRef}
      aria-label={dict.catalog.topicTabs.navLabel}
      className="sticky top-0 z-10 flex overflow-x-auto border-b"
      style={{ borderColor: 'var(--aq-border)', background: 'var(--aq-bg)' }}
    >
      {tabs.map((tab) => {
        const selected = tab === active;
        return (
          <Link
            key={tab}
            ref={selected ? activeRef : undefined}
            href={topicTabHref(topicId, tab)}
            scroll={false}
            aria-current={selected ? 'page' : undefined}
            className="-mb-px flex min-h-11 flex-shrink-0 items-center whitespace-nowrap border-b-2 px-2 text-[13px] font-semibold transition-colors duration-150 hover:text-[var(--aq-text)] sm:px-4 sm:text-[14px]"
            style={{
              borderColor: selected ? 'var(--aq-accent)' : 'transparent',
              color: selected ? 'var(--aq-accent)' : 'var(--aq-text2)',
            }}
          >
            {labels[tab]}
          </Link>
        );
      })}
    </nav>
  );
}
