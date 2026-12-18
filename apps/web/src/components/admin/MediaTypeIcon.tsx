import type { Media } from '@web/lib/admin-media-api';

const DOCUMENT_PATH =
  'M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z';
const VIDEO_PATH =
  'M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z';
const IMAGE_PATH =
  'M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z';

/** The coloured tile that tells a PDF, a video and an image apart in a media row. */
export function MediaTypeIcon({ type }: { type: Media['type'] }) {
  const isPdf = type === 'application/pdf';
  const isVideo = type.startsWith('video/');
  const isImage = type.startsWith('image/');

  return (
    <div className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg ${
      isPdf ? 'bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-400' :
      isVideo ? 'bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-400' :
      isImage ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400' :
      'bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400'
    }`}>
      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d={isVideo ? VIDEO_PATH : isImage ? IMAGE_PATH : DOCUMENT_PATH}
        />
      </svg>
    </div>
  );
}
