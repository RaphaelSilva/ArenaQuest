/**
 * Profile limits (RFC 0031 section 4).
 *
 * Pure: no I/O, no environment read, no framework import, no provider type —
 * callable from the Worker and from the web build alike. It lives here for the
 * reason `domain/notes/limits.ts` does: the API's write rules and the page's
 * counters need the same numbers, and two literals would drift.
 */

import { MEDIA_SIZE_LIMIT_BYTES } from '../media/limits';

/** Shortest display name, in characters, counted after trimming. */
export const PROFILE_NAME_MIN = 2;

/** Longest display name, in characters, counted after trimming. */
export const PROFILE_NAME_MAX = 80;

/**
 * Longest *Sobre mim* text, in characters (`String.length`), **counted on the
 * stored source** — after `sanitizeProfileBio`, not on what was typed.
 */
export const PROFILE_BIO_MAX = 500;

/**
 * Byte ceiling of a profile photo. **Read from** the media table rather than
 * restated: `MEDIA_SIZE_LIMIT_BYTES` stays the single source of truth for a
 * byte ceiling, and every image type shares one value there.
 */
export const AVATAR_MAX_BYTES = MEDIA_SIZE_LIMIT_BYTES['image/jpeg'];
