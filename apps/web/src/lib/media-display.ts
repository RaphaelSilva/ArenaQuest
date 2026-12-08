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
 * The title shown for a media: its file name without the extension, with `_`
 * and `-` turned into spaces. Falls back to the raw file name when nothing
 * readable is left (e.g. `---.mp4`).
 */
export function mediaDisplayTitle(media: MediaTitleSource): string {
  const raw = media.originalName ?? '';
  // Drop the last extension only; a leading dot (".env") is not an extension.
  const withoutExtension = raw.replace(/(?!^)\.[^./\\\s]+$/, '');
  const title = withoutExtension.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return title || raw.trim() || raw;
}
