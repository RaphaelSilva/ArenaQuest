'use client';

import { useSyncExternalStore } from 'react';
import { readStored, subscribeStored, writeStored } from './device-store';

/** Where the show-archived choice is kept. Absent means the default: shown. */
export const SHOW_ARCHIVED_KEY = 'aq:admin:topics:show-archived';

/**
 * Whether archived items are listed — one choice per device, shared by every
 * backoffice list (the key keeps the name it was first stored under). They are visible by default
 * (RFC 0029, R5); only an explicit "hide" is remembered as such.
 */
export function useShowArchived(): [boolean, (show: boolean) => void] {
  const raw = useSyncExternalStore(subscribeStored, () => readStored(SHOW_ARCHIVED_KEY), () => null);
  return [raw !== 'false', (show) => writeStored(SHOW_ARCHIVED_KEY, show ? 'true' : 'false')];
}
