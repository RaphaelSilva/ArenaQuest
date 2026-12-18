/**
 * The per-device lists of the admin topics screens: ids only, most recent
 * first, capped; storage that is unreadable or blocked behaves as empty.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  RECENT_TOPICS_KEY,
  RECENT_TOPICS_MAX,
  readRecentTopicIds,
  recordRecentTopic,
} from '../recent-topics';

beforeEach(() => {
  window.localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('recent topics', () => {
  it('is empty when nothing was opened', () => {
    expect(readRecentTopicIds()).toEqual([]);
  });

  it('keeps the most recent first and stores ids only', () => {
    recordRecentTopic('a');
    recordRecentTopic('b');
    recordRecentTopic('c');
    expect(readRecentTopicIds()).toEqual(['c', 'b', 'a']);
    expect(window.localStorage.getItem(RECENT_TOPICS_KEY)).toBe('["c","b","a"]');
  });

  it('moves a topic opened again to the head without repeating it', () => {
    recordRecentTopic('a');
    recordRecentTopic('b');
    recordRecentTopic('a');
    expect(readRecentTopicIds()).toEqual(['a', 'b']);
  });

  it('remembers a small fixed number of topics', () => {
    for (let i = 0; i < RECENT_TOPICS_MAX + 3; i += 1) recordRecentTopic(`t${i}`);
    const ids = readRecentTopicIds();
    expect(ids).toHaveLength(RECENT_TOPICS_MAX);
    expect(ids[0]).toBe(`t${RECENT_TOPICS_MAX + 2}`);
  });

  it('reads a stored value that is not a list of ids as empty', () => {
    window.localStorage.setItem(RECENT_TOPICS_KEY, '{not json');
    expect(readRecentTopicIds()).toEqual([]);
    window.localStorage.setItem(RECENT_TOPICS_KEY, '{"a":1}');
    expect(readRecentTopicIds()).toEqual([]);
    window.localStorage.setItem(RECENT_TOPICS_KEY, '["a", 3, null, "", "b"]');
    expect(readRecentTopicIds()).toEqual(['a', 'b']);
  });

  it('behaves as empty, and never throws, when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => recordRecentTopic('a')).not.toThrow();
    expect(readRecentTopicIds()).toEqual([]);
  });
});
