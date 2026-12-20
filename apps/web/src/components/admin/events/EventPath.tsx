'use client';

import Link from 'next/link';
import { useDict } from '@web/context/dict-context';
import { adminEventHref } from './AdminEventTabs';

const LINK_CLASS = 'transition-colors duration-150 hover:text-[var(--aq-text)]';

/**
 * The way to the event: `Eventos / Seminário`, the first segment a link to
 * the start screen. Under 640 px it collapses to one back link.
 */
export function EventPath({ title }: { title: string }) {
  const dict = useDict();
  const d = dict.admin.events.shell;

  return (
    <nav aria-label={d.pathLabel} className="text-sm" style={{ color: 'var(--aq-text2)' }}>
      {/* Phone: one back link, 44 px tall */}
      <Link
        href={adminEventHref(null)}
        className={`-ml-1 flex min-h-11 min-w-0 items-center gap-1.5 sm:hidden ${LINK_CLASS}`}
        data-testid="event-path-back"
      >
        <svg aria-hidden="true" className="h-4 w-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
        </svg>
        <span className="truncate">{d.backToStart}</span>
      </Link>

      {/* From 640 px: both segments */}
      <ol className="hidden min-w-0 flex-wrap items-center gap-x-2 gap-y-1 sm:flex" data-testid="event-path-segments">
        <li>
          <Link href={adminEventHref(null)} className={LINK_CLASS}>{d.pathRoot}</Link>
        </li>
        <li className="flex min-w-0 items-center gap-2">
          <span aria-hidden="true">/</span>
          <span aria-current="page" className="truncate font-medium" style={{ color: 'var(--aq-text)' }}>
            {title}
          </span>
        </li>
      </ol>
    </nav>
  );
}
