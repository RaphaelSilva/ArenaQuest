'use client';

import { useMemo, useRef, useState } from 'react';
import { isArchivedTopic } from '@web/components/admin/topics/use-archive-topic';
import { useDict } from '@web/context/dict-context';
import { AdminTasksApiError } from '@web/lib/admin-tasks-api';
import type { TopicNode } from '@web/lib/admin-topics-api';

type UseLinkedTopicsOptions = {
  /** The saved list of linked topic ids, as the task detail carries it. */
  saved: readonly string[];
  /** Every loaded topic (`GET /admin/topics`). */
  topics: readonly TopicNode[];
  /** Whether a draft topic may be offered. An archived one never is. */
  offerDrafts: boolean;
  /** When given, only these ids may be offered — a stage picks among the task's own topics. */
  within?: readonly string[];
  /** Sends the **full** new list and re-reads the task; a rejection restores the saved list. */
  save: (ids: string[]) => Promise<void>;
};

export type LinkedTopics = {
  /** The ids to show: the list being saved while a request is out, the saved one otherwise. */
  ids: readonly string[];
  /** The ids the picker never offers: the linked ones and the topics the rule leaves out. */
  exclude: string[];
  /** `true` while a change is being saved. */
  busy: boolean;
  /** The refusal of the last change, or `''`. */
  error: string;
  /** Links a topic; resolves `true` once saved, `false` when refused or already linked. */
  add: (topicId: string) => Promise<boolean>;
  /** Unlinks an id — a known topic or a raw one; resolves `true` once saved. */
  remove: (topicId: string) => Promise<boolean>;
};

/**
 * The add / remove logic of a linked-topics list — the task's (*Tópicos*) and
 * a stage's (*Tópicos da etapa…*). Every change sends the whole list: the
 * saved ids, unknown ones included, plus or minus one. The new list is shown
 * at once; a refusal puts the saved list back and is reported in `error`.
 */
export function useLinkedTopics({ saved, topics, offerDrafts, within, save }: UseLinkedTopicsOptions): LinkedTopics {
  const dict = useDict();
  const d = dict.admin.tasks;
  const [pending, setPending] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  /** The list the last queued change asked for; `null` when nothing is out. */
  const shown = useRef<string[] | null>(null);
  const tail = useRef<Promise<boolean>>(Promise.resolve(true));
  const inFlight = useRef(0);

  const ids = pending ?? saved;
  const exclude = useMemo(() => {
    const allowed = within ? new Set(within) : null;
    return [
      ...ids,
      ...topics
        .filter(
          (topic) =>
            isArchivedTopic(topic) ||
            (!offerDrafts && topic.status !== 'published') ||
            (allowed !== null && !allowed.has(topic.id)),
        )
        .map((topic) => topic.id),
    ];
  }, [ids, topics, offerDrafts, within]);

  /**
   * Changes made while a request is out are queued, each built on the list
   * the one before it asked for; a refusal drops the rest of the burst.
   */
  function change(compute: (ids: readonly string[]) => string[] | null): Promise<boolean> {
    const next = compute(shown.current ?? saved);
    if (!next) return Promise.resolve(false);
    shown.current = next;
    setPending(next);
    setError('');
    inFlight.current += 1;
    const run = tail.current
      .then(async (ok) => {
        if (!ok) return false;
        try {
          await save(next);
          return true;
        } catch (err) {
          // The API's error is a code, never shown raw.
          const code = err instanceof AdminTasksApiError ? err.code : '';
          setError(
            code === 'LINKED_TOPIC_NOT_PUBLISHED'
              ? d.errors.linkedTopicNotPublished
              : code === 'STAGE_TOPIC_NOT_IN_TASK'
                ? d.stages.errorTopicNotInTask
                : d.errors.failedTopicLinks,
          );
          return false;
        }
      })
      .finally(() => {
        inFlight.current -= 1;
        if (inFlight.current > 0) return;
        // Settled: back to the saved list — the one `save` re-read, or the old one after a refusal.
        shown.current = null;
        tail.current = Promise.resolve(true);
        setPending(null);
      });
    tail.current = run;
    return run;
  }

  return {
    ids,
    exclude,
    busy: pending !== null,
    error,
    add: (topicId) => change((current) => (current.includes(topicId) ? null : [...current, topicId])),
    remove: (topicId) => change((current) => current.filter((id) => id !== topicId)),
  };
}
