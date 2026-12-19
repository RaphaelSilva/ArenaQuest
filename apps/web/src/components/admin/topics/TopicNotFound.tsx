'use client';

import Link from 'next/link';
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
    <div
      className="flex flex-1 flex-col items-center justify-center gap-3 overflow-y-auto p-8 text-center"
      data-testid="admin-topic-not-found"
    >
      {error ? (
        <p role="alert" className="text-sm" style={{ color: 'var(--aq-error)' }}>{error}</p>
      ) : (
        <>
          <h1
            className="text-xl font-bold"
            style={{ color: 'var(--aq-text)', fontFamily: "'Space Grotesk', sans-serif" }}
          >
            {d.title}
          </h1>
          <p className="max-w-md text-sm" style={{ color: 'var(--aq-text2)' }}>{d.message}</p>
        </>
      )}
      <Link
        href={adminTopicHref(null)}
        className="flex min-h-11 items-center text-sm font-semibold hover:underline"
        style={{ color: 'var(--aq-accent)' }}
      >
        {d.backLink}
      </Link>
    </div>
  );
}
