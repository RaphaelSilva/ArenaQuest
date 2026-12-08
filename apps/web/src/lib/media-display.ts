/**
 * Display helpers for course media (RFC 0028 §4, §7). The catalog and the
 * backoffice both read the title from here, so they never disagree.
 */

/** The fields a display title is derived from. */
export type MediaTitleSource = {
  originalName: string;
  /** The title staff set; absent, `null` or blank falls back to the file name. */
  title?: string | null;
};

/** Whether a media MIME type is played by the video player. */
export function isVideoMedia(media: { type: string }): boolean {
  const type = media.type.toLowerCase();
  return type.includes('video') || type.includes('mp4');
}

/**
 * The title derived from a file name: the name without its extension, with `_`
 * and `-` turned into spaces. Falls back to the raw file name when nothing
 * readable is left (e.g. `---.mp4`). This is what a media with no stored title
 * shows, and the placeholder of the backoffice title field.
 */
export function mediaFileNameTitle(originalName: string): string {
  const raw = originalName ?? '';
  // Drop the last extension only; a leading dot (".env") is not an extension.
  const withoutExtension = raw.replace(/(?!^)\.[^./\\\s]+$/, '');
  const title = withoutExtension.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return title || raw.trim() || raw;
}

/**
 * The title shown for a media: the stored title when it holds anything
 * readable, otherwise the title derived from the file name.
 */
export function mediaDisplayTitle(media: MediaTitleSource): string {
  const stored = typeof media.title === 'string' ? media.title.trim() : '';
  return stored || mediaFileNameTitle(media.originalName);
}

/**
 * A duration as `m:ss`, or `h:mm:ss` from one hour. Returns `null` when the
 * duration is unknown — `null`, `undefined`, not finite, or not positive —
 * because unknown is not zero: the caller then shows nothing at all.
 */
export function formatMediaDuration(seconds: number | null | undefined): string | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return null;
  const total = Math.floor(seconds);
  if (total <= 0) return null;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  const secs = pad(total % 60);
  return hours > 0 ? `${hours}:${pad(minutes)}:${secs}` : `${minutes}:${secs}`;
}
