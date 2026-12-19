'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { readStored, subscribeStored, writeStored } from '@web/components/admin/shared/device-store';

/** Where *Continuar editando* keeps its list: topic ids only, most recent first. */
export const RECENT_TOPICS_KEY = 'aq:admin:topics:recent';
/** How many topics the list remembers. */
export const RECENT_TOPICS_MAX = 4;

function parse(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    const ids = value.filter((id): id is string => typeof id === 'string' && id !== '');
    return [...new Set(ids)].slice(0, RECENT_TOPICS_MAX);
  } catch {
    return [];
  }
}

/** The ids last opened on this device, most recent first; empty when storage is unavailable. */
export function readRecentTopicIds(): string[] {
  return parse(readStored(RECENT_TOPICS_KEY));
}

/** Puts a topic at the head of the list. Only its id is stored. */
export function recordRecentTopic(id: string): void {
  if (!id) return;
  const next = [id, ...readRecentTopicIds().filter((other) => other !== id)].slice(0, RECENT_TOPICS_MAX);
  writeStored(RECENT_TOPICS_KEY, JSON.stringify(next));
}

/** `readRecentTopicIds`, kept current. Empty on the server and until hydration. */
export function useRecentTopicIds(): string[] {
  const raw = useSyncExternalStore(subscribeStored, () => readStored(RECENT_TOPICS_KEY), () => null);
  return useMemo(() => parse(raw), [raw]);
}
