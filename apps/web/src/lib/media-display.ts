/**
 * Display helpers for course media (RFC 0028 §4). Media has no stored title
 * yet, so the list shows one derived from the uploaded file name.
 */

/** The fields a display title is derived from. */
export type MediaTitleSource = {
  originalName: string;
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

/** The title shown for a media. */
export function mediaDisplayTitle(media: MediaTitleSource): string {
  return mediaFileNameTitle(media.originalName);
}
