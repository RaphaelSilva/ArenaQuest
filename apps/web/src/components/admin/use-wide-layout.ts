'use client';

import { useSyncExternalStore } from 'react';

/** Tailwind's `sm` breakpoint: from here up the admin lists keep their desktop row. */
const WIDE_QUERY = '(min-width: 640px)';

function hasMatchMedia(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function';
}

function subscribe(onChange: () => void): () => void {
  if (!hasMatchMedia()) return () => {};
  const query = window.matchMedia(WIDE_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

function getSnapshot(): boolean {
  return !hasMatchMedia() || window.matchMedia(WIDE_QUERY).matches;
}

/**
 * Whether the viewport is at least 640 px wide. It lets a list mount one row
 * layout at a time instead of rendering both and hiding one with CSS, which
 * would leave a duplicate set of controls for the keyboard and for assistive
 * technology. The server render, and an environment without `matchMedia`,
 * answer with the desktop layout.
 */
export function useWideLayout(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, () => true);
}
