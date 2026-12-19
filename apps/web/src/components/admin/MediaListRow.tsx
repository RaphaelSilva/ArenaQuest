'use client';

import { useRef, useState } from 'react';
import type { Media } from '@web/lib/admin-media-api';
import { mediaFileNameTitle } from '@web/lib/media-display';
import { Spinner } from '@web/components/spinner';
import { useDict } from '@web/context/dict-context';
import { MediaTypeIcon } from './MediaTypeIcon';
import type { MoveDirection } from './use-media-list';

/** The longest title the API accepts. */
export const MEDIA_TITLE_MAX_LENGTH = 120;

type MediaTitleFieldProps = {
  item: Media;
  /** Saves the title (`null` clears it) and resolves to whether it was stored. */
  onSave: (title: string | null) => Promise<boolean>;
};

/**
 * The inline title of one media row. Saves on blur or Enter when the trimmed
 * value differs from the stored one — an empty value clears the title — and
 * Escape puts the stored value back.
 */
function MediaTitleField({ item, onSave }: MediaTitleFieldProps) {
  const dict = useDict();
  const d = dict.admin.topics.media.list;
  const stored = item.title ?? '';
  const [draft, setDraft] = useState(stored);
  const [syncedStored, setSyncedStored] = useState(stored);
  const revertOnBlur = useRef(false);

  // Follow the stored title when a save or a reload changes it.
  if (stored !== syncedStored) {
    setSyncedStored(stored);
    setDraft(stored);
  }

  const commit = async () => {
    if (revertOnBlur.current) {
      revertOnBlur.current = false;
      setDraft(stored);
      return;
    }
    const trimmed = draft.trim();
    const next = trimmed === '' ? null : trimmed;
    if (next === (item.title ?? null)) {
      setDraft(stored);
      return;
    }
    if (!(await onSave(next))) setDraft(stored);
  };

  return (
    <div className="flex items-center gap-1">
      <input
        type="text"
        value={draft}
        maxLength={MEDIA_TITLE_MAX_LENGTH}
        placeholder={mediaFileNameTitle(item.originalName)}
        aria-label={d.titleLabel(item.originalName)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            revertOnBlur.current = true;
            e.currentTarget.blur();
          }
        }}
        className="w-full min-w-0 rounded-md border border-zinc-200 bg-transparent px-2 py-1 text-sm font-medium text-zinc-900 placeholder:font-normal placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 dark:border-zinc-700 dark:text-zinc-100 dark:placeholder:text-zinc-500"
      />
      {item.title !== null && item.title !== undefined && (
        <button
          type="button"
          // Keep the field focused, so its blur does not save a draft first.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void onSave(null)}
          className="flex-shrink-0 rounded-full p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          title={d.titleClear(item.originalName)}
          aria-label={d.titleClear(item.originalName)}
        >
          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      )}
    </div>
  );
}

export type MediaListRowProps = {
  item: Media;
  /** Position among the ready rows, `-1` for a row that is not ready. */
  readyIndex: number;
  readyCount: number;
  deleting: boolean;
  onSaveTitle: (title: string | null) => Promise<boolean>;
  onMove: (direction: MoveDirection) => void;
  onMoveToTopic: () => void;
  onDelete: () => void;
};

type MediaListDesktopRowProps = MediaListRowProps & {
  /** The id of the row being dragged, if any. */
  draggingId: string | null;
  dragOver: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDragOverRow: () => void;
  onDropOnRow: () => void;
};

/**
 * The media row from 640 px up: drag handle, inline title, move up and down,
 * open, move to another topic and delete, all on the row.
 */
export function MediaListRow({
  item,
  readyIndex,
  readyCount,
  deleting,
  onSaveTitle,
  onMove,
  onMoveToTopic,
  onDelete,
  draggingId,
  dragOver,
  onDragStart,
  onDragEnd,
  onDragOverRow,
  onDropOnRow,
}: MediaListDesktopRowProps) {
  const dict = useDict();
  const d = dict.admin.topics.media;
  const isReady = item.status === 'ready';
  const displayName = item.title ?? mediaFileNameTitle(item.originalName);
  const isDropTarget = isReady && draggingId !== null && draggingId !== item.id;

  return (
    <li
      onDragOver={isDropTarget ? (e) => {
        e.preventDefault();
        onDragOverRow();
      } : undefined}
      onDrop={isDropTarget ? (e) => {
        e.preventDefault();
        onDropOnRow();
      } : undefined}
      className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 p-4 transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/50 ${
        draggingId === item.id ? 'opacity-50' : ''
      } ${isDropTarget && dragOver ? 'ring-2 ring-inset ring-indigo-400' : ''}`}
    >
      <div className="flex min-w-0 flex-1 basis-64 items-center gap-3">
        {isReady && (
          // Pointer-only affordance: the move up / move down buttons are the keyboard and touch path.
          <span
            draggable
            aria-hidden="true"
            title={d.list.dragToReorder}
            onDragStart={(e) => {
              e.dataTransfer?.setData('text/plain', item.id);
              if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
              onDragStart();
            }}
            onDragEnd={onDragEnd}
            className="flex-shrink-0 cursor-grab text-zinc-300 hover:text-zinc-500 active:cursor-grabbing dark:text-zinc-600 dark:hover:text-zinc-400"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
              <path d="M9 5a1.5 1.5 0 110 3 1.5 1.5 0 010-3zm6 0a1.5 1.5 0 110 3 1.5 1.5 0 010-3zM9 10.5a1.5 1.5 0 110 3 1.5 1.5 0 010-3zm6 0a1.5 1.5 0 110 3 1.5 1.5 0 010-3zM9 16a1.5 1.5 0 110 3 1.5 1.5 0 010-3zm6 0a1.5 1.5 0 110 3 1.5 1.5 0 010-3z" />
            </svg>
          </span>
        )}
        <MediaTypeIcon type={item.type} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {isReady ? (
            <MediaTitleField item={item} onSave={onSaveTitle} />
          ) : (
            <span className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
              {item.originalName}
            </span>
          )}
          <span className="truncate text-xs text-zinc-500 dark:text-zinc-400">
            {isReady && (
              <>
                <span>{item.originalName}</span>
                {' • '}
              </>
            )}
            {(item.sizeBytes / 1024 / 1024).toFixed(2)} MB • {item.status}
          </span>
        </div>
      </div>

      <div className="ml-auto flex items-center gap-1">
        {isReady && (
          <>
            <button
              type="button"
              data-move-id={item.id}
              data-move-direction="up"
              onClick={() => onMove('up')}
              disabled={readyIndex === 0}
              className="rounded-full p-2 text-zinc-400 hover:bg-zinc-100 hover:text-indigo-600 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-indigo-400"
              title={d.list.moveUp(displayName)}
              aria-label={d.list.moveUp(displayName)}
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
              </svg>
            </button>
            <button
              type="button"
              data-move-id={item.id}
              data-move-direction="down"
              onClick={() => onMove('down')}
              disabled={readyIndex === readyCount - 1}
              className="rounded-full p-2 text-zinc-400 hover:bg-zinc-100 hover:text-indigo-600 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-indigo-400"
              title={d.list.moveDown(displayName)}
              aria-label={d.list.moveDown(displayName)}
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>
          </>
        )}
         {item.url && (
          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-full p-2 text-zinc-400 hover:bg-zinc-100 hover:text-indigo-600 dark:hover:bg-zinc-800 dark:hover:text-indigo-400"
            title={d.list.downloadView}
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
            </svg>
          </a>
        )}
        {isReady && (
          <button
            type="button"
            onClick={onMoveToTopic}
            className="rounded-full p-2 text-zinc-400 hover:bg-zinc-100 hover:text-indigo-600 dark:hover:bg-zinc-800 dark:hover:text-indigo-400"
            title={d.list.moveTo}
            aria-label={d.list.moveTo}
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7zm9 6h5m0 0l-2-2m2 2l-2 2" />
            </svg>
          </button>
        )}
        <button
          onClick={onDelete}
          disabled={deleting}
          className="rounded-full p-2 text-zinc-400 hover:bg-zinc-100 hover:text-red-600 disabled:opacity-50 dark:hover:bg-zinc-800 dark:hover:text-red-400"
          title={d.list.delete}
        >
          {deleting ? (
             <Spinner className="h-4 w-4" />
          ) : (
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
            </svg>
          )}
        </button>
      </div>
    </li>
  );
}
