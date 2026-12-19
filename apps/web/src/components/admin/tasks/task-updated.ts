import { toMilliseconds } from '@arenaquest/shared/domain/time';
import type { Dictionary } from '@web/i18n/types';

/** `YYYY-MM-DD HH:MM:SS`, the zone-less form the API stores its dates in — always UTC. */
const SQL_UTC = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}(?:\.\d+)?)$/;

/**
 * The instant of an API date. The zone-less form is read as UTC, which it is;
 * left to `Date.parse` it would be taken for the browser's local time.
 */
function parseApiDate(value: string): number {
  const sql = SQL_UTC.exec(value);
  return Date.parse(sql ? `${sql[1]}T${sql[2]}Z` : value);
}

/**
 * How long ago a task was last updated, in the build's language: the shared
 * time units decide the bucket and the dictionary writes the sentence — no
 * `Intl`, no runtime locale. A date that cannot be read, or one in the future
 * (a clock that disagrees with the server), reads as "just now".
 */
export function formatTaskUpdated(dict: Dictionary, updatedAt: string, now: number = Date.now()): string {
  const t = dict.admin.tasks.start.updated;
  const elapsed = now - parseApiDate(updatedAt);
  if (!Number.isFinite(elapsed) || elapsed < toMilliseconds(1, 'minutes')) return t.justNow;

  const whole = (unitMs: number) => Math.floor(elapsed / unitMs);
  const day = toMilliseconds(1, 'days');
  if (elapsed < toMilliseconds(1, 'hours')) return t.minutes(whole(toMilliseconds(1, 'minutes')));
  if (elapsed < day) return t.hours(whole(toMilliseconds(1, 'hours')));
  if (elapsed < toMilliseconds(1, 'weeks')) return t.days(whole(day));
  if (elapsed < 30 * day) return t.weeks(whole(toMilliseconds(1, 'weeks')));
  if (elapsed < 365 * day) return t.months(whole(30 * day));
  return t.years(whole(365 * day));
}
