'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import type { TopicNode, TopicProgressStatus, TopicWithMedia } from '@web/lib/topics-api';
import type { BadgeItem } from '@web/lib/account-api';
import { buildTrail, countDeep } from '@web/lib/topic-tree';

/** What the topic shell loads once and every tab of `/catalog/{id}` reads. */
export type TopicPageData = {
  topicId: string;
  topic: TopicWithMedia;
  /** Every published topic, for the trail and the "has children" lookups. */
  allTopics: TopicNode[];
  /** Root → this topic. */
  trail: TopicNode[];
  totalInBranch: number;
  progressMap: Map<string, TopicProgressStatus>;
  badges: BadgeItem[];
  /** Reports a visit to the topic (progress). */
  reportVisit: () => void;
  /** Reports a watched video. Fire-and-forget: a failed report never interrupts playback. */
  reportVideoWatched: (mediaId: string) => void;
};

export type TopicPageState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: TopicPageData };

const TopicPageContext = createContext<TopicPageState | null>(null);

type Loaded = {
  topicId: string;
  topic: TopicWithMedia | null;
  allTopics: TopicNode[];
  progressMap: Map<string, TopicProgressStatus>;
  badges: BadgeItem[];
  error: string;
};

type TopicPageProviderProps = {
  topicId: string;
  children: ReactNode;
};

/**
 * Loads the topic, the topic list, the progress map and the badges **once**
 * for the whole `/catalog/{id}` segment. It lives in the segment's layout, so
 * switching tabs refetches nothing.
 */
export function TopicPageProvider({ topicId, children }: TopicPageProviderProps) {
  const dict = useDict();
  const client = useApiClient();
  const errorNotFound = dict.catalog.topicPage.errorNotFound;
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    let active = true;

    Promise.all([
      client.topics.getById(topicId),
      client.topics.list(),
      client.topics.listProgress(),
      client.account.getBadges().catch(() => [] as BadgeItem[]),
    ]).then(([topic, allTopics, progressEntries, badges]) => {
      if (!active) return;
      setLoaded({
        topicId,
        topic,
        allTopics,
        progressMap: new Map(progressEntries.map((p) => [p.topicNodeId, p.status])),
        badges,
        error: '',
      });
    }).catch((err: unknown) => {
      if (!active) return;
      setLoaded({
        topicId,
        topic: null,
        allTopics: [],
        progressMap: new Map(),
        badges: [],
        error: err instanceof Error ? err.message : errorNotFound,
      });
    });

    return () => { active = false; };
  }, [client, topicId, errorNotFound]);

  const reportVisit = useCallback(() => {
    // Fire-and-forget: a failed visit report must never surface in the UI.
    void Promise.resolve()
      .then(() => client.topics.visit(topicId))
      .catch(() => undefined);
  }, [client, topicId]);

  const reportVideoWatched = useCallback((mediaId: string) => {
    void Promise.resolve()
      .then(() => client.topics.markVideoWatched(topicId, mediaId))
      .catch((err: unknown) => {
        if (process.env.NODE_ENV === 'development') {
          console.warn('markVideoWatched failed', err);
        }
      });
  }, [client, topicId]);

  const state = useMemo<TopicPageState>(() => {
    // A result for another topic id is stale: the new topic is still loading.
    if (!loaded || loaded.topicId !== topicId) return { status: 'loading' };
    if (loaded.error || !loaded.topic) {
      return { status: 'error', message: loaded.error || errorNotFound };
    }
    return {
      status: 'ready',
      data: {
        topicId,
        topic: loaded.topic,
        allTopics: loaded.allTopics,
        trail: buildTrail(loaded.allTopics, topicId),
        totalInBranch: countDeep(loaded.allTopics, topicId),
        progressMap: loaded.progressMap,
        badges: loaded.badges,
        reportVisit,
        reportVideoWatched,
      },
    };
  }, [loaded, topicId, errorNotFound, reportVisit, reportVideoWatched]);

  return <TopicPageContext.Provider value={state}>{children}</TopicPageContext.Provider>;
}

/** The loading / error / ready state of the topic shell. */
export function useTopicPageState(): TopicPageState {
  const state = useContext(TopicPageContext);
  if (!state) throw new Error('useTopicPageState must be used inside <TopicPageProvider>');
  return state;
}

/**
 * The loaded topic. Only for components the shell renders once the topic is
 * ready — the tabs and the tab bar.
 */
export function useTopicPage(): TopicPageData {
  const state = useTopicPageState();
  if (state.status !== 'ready') throw new Error('useTopicPage requires a loaded topic');
  return state.data;
}
