/**
 * Reads how long a video file is, in the browser, before it is finalized.
 *
 * Best-effort by contract: the result is a display hint, so every failure —
 * an unreadable container, a codec the browser cannot parse, a stalled read,
 * a missing DOM — resolves to `null` and the upload proceeds without it.
 * This function never rejects and never outlives its timeout.
 */

/** The range the finalize endpoint accepts; anything outside it is a `400`. */
export const MIN_DURATION_SECONDS = 1;
export const MAX_DURATION_SECONDS = 86_400;

const DEFAULT_TIMEOUT_MS = 3000;

export type ReadVideoDurationOptions = {
  /** How long to wait for the metadata before giving up. */
  timeoutMs?: number;
};

/**
 * Normalises a raw media-element duration to whole seconds, or `null` when it
 * is not a value the API would accept (`NaN`, `Infinity`, zero, over a day).
 */
export function toDurationSeconds(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  const seconds = Math.round(raw);
  if (seconds < MIN_DURATION_SECONDS || seconds > MAX_DURATION_SECONDS) return null;
  return seconds;
}

export function readVideoDuration(
  file: File,
  { timeoutMs = DEFAULT_TIMEOUT_MS }: ReadVideoDurationOptions = {},
): Promise<number | null> {
  if (!file.type.startsWith('video/')) return Promise.resolve(null);
  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return Promise.resolve(null);
  }

  return new Promise<number | null>((resolve) => {
    let objectUrl: string | null = null;
    let video: HTMLVideoElement | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let settled = false;

    const settle = (value: number | null) => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      try {
        if (video) {
          video.onloadedmetadata = null;
          video.onerror = null;
          // Detach the source so the browser drops the file handle.
          video.removeAttribute('src');
          video.load();
        }
      } catch {
        // Cleanup is best-effort too.
      }
      try {
        if (objectUrl !== null) URL.revokeObjectURL(objectUrl);
      } catch {
        // Same.
      }
      resolve(value);
    };

    try {
      timer = setTimeout(() => settle(null), timeoutMs);
      objectUrl = URL.createObjectURL(file);
      video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      const element = video;
      video.onloadedmetadata = () => settle(toDurationSeconds(element.duration));
      video.onerror = () => settle(null);
      video.src = objectUrl;
    } catch {
      settle(null);
    }
  });
}
