/**
 * Where a visitor was heading when the protected layout sent them to `/login`.
 *
 * A payer who comes back from the hosted checkout in a tab that has no session
 * (another browser profile, a blocked cross-site cookie, an expired refresh
 * token) lands on `/settings/billing?checkout=…`, is redirected to the login
 * page, and used to be dropped on the dashboard after signing in — the
 * confirmation of the payment they had just made was never shown.
 *
 * The destination is kept in `sessionStorage`: it stays in the tab that asked
 * for it, survives the password form and the Google round trip alike, and never
 * travels in a URL. Only a same-origin path is ever stored or returned.
 */
export const POST_LOGIN_DESTINATION_KEY = 'aq:post-login-destination';

const DEFAULT_DESTINATION = '/dashboard';
const MAX_LENGTH = 512;

/** A path of this application, or `null`: never another origin, never an auth page. */
export function safeDestination(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_LENGTH) return null;
  // One leading slash only: `//host` and `/\host` are other origins to a browser.
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return null;
  if (/[\u0000-\u001f]/.test(raw)) return null;
  const path = raw.split(/[?#]/, 1)[0];
  if (path === '/' || path === '/login' || path.startsWith('/auth/')) return null;
  return raw;
}

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** Called by the protected layout just before it sends the visitor to `/login`. */
export function rememberDestination(pathAndSearch: string): void {
  const destination = safeDestination(pathAndSearch);
  const store = storage();
  if (!store) return;
  try {
    if (destination === null || destination === DEFAULT_DESTINATION) store.removeItem(POST_LOGIN_DESTINATION_KEY);
    else store.setItem(POST_LOGIN_DESTINATION_KEY, destination);
  } catch {
    // Storage full or refused: the visitor lands on the dashboard, as before.
  }
}

/** The remembered destination, read once; the dashboard when there is none. */
export function takeDestination(): string {
  const store = storage();
  if (!store) return DEFAULT_DESTINATION;
  try {
    const stored = store.getItem(POST_LOGIN_DESTINATION_KEY);
    store.removeItem(POST_LOGIN_DESTINATION_KEY);
    return safeDestination(stored) ?? DEFAULT_DESTINATION;
  } catch {
    return DEFAULT_DESTINATION;
  }
}
