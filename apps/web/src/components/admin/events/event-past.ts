const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * *Realizado*: the API's own predicate — the end has passed or, with no end,
 * one day after the start has passed. (`isPastEvent` on the public board
 * compares the bare start; the backoffice follows the API.) An unparseable
 * instant is never past.
 */
export function isEventDone(event: { startsAt: string; endsAt: string | null }, now: number = Date.now()): boolean {
  const end = event.endsAt ? Date.parse(event.endsAt) : Date.parse(event.startsAt) + DAY_MS;
  return Number.isFinite(end) && end < now;
}
