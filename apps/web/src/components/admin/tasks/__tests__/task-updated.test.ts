import { describe, expect, it } from 'vitest';
import { dictEn } from '@web/i18n/dict-en';
import { dictPt } from '@web/i18n/dict-pt';
import { formatTaskUpdated } from '../task-updated';

const NOW = Date.parse('2026-06-15T12:00:00Z');
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const t = dictPt.admin.tasks.start.updated;

describe('formatTaskUpdated', () => {
  it.each([
    [30_000, t.justNow],
    [5 * MIN, t.minutes(5)],
    [HOUR, t.hours(1)],
    [23 * HOUR, t.hours(23)],
    [2 * DAY, t.days(2)],
    [7 * DAY, t.weeks(1)],
    [20 * DAY, t.weeks(2)],
    [30 * DAY, t.months(1)],
    [120 * DAY, t.months(4)],
    [365 * DAY, t.years(1)],
  ])('%d ms ago', (elapsed, expected) => {
    expect(formatTaskUpdated(dictPt, ago(elapsed), NOW)).toBe(expected);
  });

  it('reads a future or unreadable date as just now', () => {
    expect(formatTaskUpdated(dictPt, ago(-HOUR), NOW)).toBe(t.justNow);
    expect(formatTaskUpdated(dictPt, 'not a date', NOW)).toBe(t.justNow);
  });

  it('reads the zone-less date the API stores as UTC, whatever the browser zone', () => {
    // 2026-06-15 09:00:00 UTC is three hours before NOW.
    expect(formatTaskUpdated(dictPt, '2026-06-15 09:00:00', NOW)).toBe(t.hours(3));
    expect(formatTaskUpdated(dictPt, '2026-06-15T09:00:00Z', NOW)).toBe(t.hours(3));
  });

  it('writes the sentence in the build language, singular and plural', () => {
    expect(formatTaskUpdated(dictPt, ago(DAY), NOW)).toBe('Atualizada há 1 dia');
    expect(formatTaskUpdated(dictPt, ago(2 * DAY), NOW)).toBe('Atualizada há 2 dias');
    expect(formatTaskUpdated(dictEn, ago(2 * DAY), NOW)).toBe('Updated 2 days ago');
  });
});
