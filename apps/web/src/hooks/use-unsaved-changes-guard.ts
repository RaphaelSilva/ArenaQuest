'use client';

import { useEffect } from 'react';

/**
 * The in-app link a click would follow, or `null` when the click is not a
 * plain same-tab navigation to another page of this origin: a modified or
 * non-primary click, a `target` other than `_self`, a download, another
 * origin (left to `beforeunload`) or a link to the page already shown.
 */
function inAppLinkOf(event: MouseEvent): HTMLAnchorElement | null {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const target = event.target;
  if (!(target instanceof Element)) return null;
  const anchor = target.closest('a[href]');
  if (!(anchor instanceof HTMLAnchorElement)) return null;
  if (anchor.target && anchor.target !== '_self') return null;
  if (anchor.hasAttribute('download')) return null;

  let url: URL;
  try {
    url = new URL(anchor.href, window.location.href);
  } catch {
    return null;
  }
  const here = window.location;
  if (url.origin !== here.origin) return null;
  if (url.pathname === here.pathname && url.search === here.search) return null;
  return anchor;
}

/**
 * Asks before unsaved edits are lost. While `dirty` is true:
 *
 * - a reload or a close goes through the browser's own `beforeunload` prompt;
 * - a click on any in-app link — the tab bar, the path, the sibling list, the
 *   application sidebar — asks `window.confirm(message)` first. The listener
 *   sits on `document` in the capture phase, so it runs before the router's
 *   own click handler; declining cancels the click, accepting lets it through.
 *
 * The browser's Back button is not intercepted: the App Router has no way to
 * hold a history navigation (RFC 0029, *Tradeoffs*). Nothing is registered
 * while the form is clean.
 */
export function useUnsavedChangesGuard(dirty: boolean, message: string): void {
  useEffect(() => {
    if (!dirty) return;

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Legacy browsers only prompt when `returnValue` is set.
      event.returnValue = '';
    };

    const onClick = (event: MouseEvent) => {
      if (!inAppLinkOf(event)) return;
      if (window.confirm(message)) return;
      event.preventDefault();
      event.stopPropagation();
    };

    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [dirty, message]);
}
