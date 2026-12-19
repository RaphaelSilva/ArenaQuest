/**
 * Per-device choices of the admin topics screens, kept in `localStorage`.
 * Storage that is missing, blocked or unreadable behaves as empty: a read
 * gives `null` and a write does nothing — the screens never fail on it.
 */

const listeners = new Set<() => void>();

/** The stored string, or `null` when there is none or storage cannot be read. */
export function readStored(key: string): string | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Stores a string and tells this page's subscribers; a refused write is dropped. */
export function writeStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    return;
  }
  for (const listener of listeners) listener();
}

/** For `useSyncExternalStore`: writes from this page and from other tabs. */
export function subscribeStored(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}
