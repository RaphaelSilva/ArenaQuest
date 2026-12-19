'use client';

import { NotFoundState } from '@web/components/admin/shared/NotFoundState';
import { useDict } from '@web/context/dict-context';
import { adminTopicHref } from './AdminTopicTabs';

type TopicNotFoundProps = {
  /** The list request's failure message; when set it replaces the not-found copy. */
  error?: string;
};

/**
 * What `/admin/topics/{id}` shows when the id matches no topic of the loaded
 * list — or when the list could not be loaded — with the way back to the
 * start screen.
 */
export function TopicNotFound({ error = '' }: TopicNotFoundProps) {
  const dict = useDict();
  const d = dict.admin.topics.notFound;

  return (
    <NotFoundState
      title={d.title}
      message={d.message}
      backHref={adminTopicHref(null)}
      backLabel={d.backLink}
      error={error}
      testId="admin-topic-not-found"
    />
  );
}
