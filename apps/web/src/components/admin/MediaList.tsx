'use client';

import { useEffect, useRef, useState } from 'react';
import { useApiClient } from '@web/context/auth-context';
import { AdminMediaApiError, type Media } from '@web/lib/admin-media-api';
import { mediaFileNameTitle } from '@web/lib/media-display';
import { Spinner } from '@web/components/spinner';
import { useDict } from '@web/context/dict-context';
import type { TopicNode } from '@web/lib/admin-topics-api';
import { MoveMediaDialog } from './MoveMediaDialog';

/** The longest title the API accepts. */
const MEDIA_TITLE_MAX_LENGTH = 120;

type MediaListProps = {
  topicId: string;
  media: Media[];
  onMediaDeleted: () => void;
  /** The topic tree the page already holds, offered as move targets. */
  topics: TopicNode[];
  /** Called after a move succeeded, with the destination's title, so the page reloads and confirms. */
  onMediaMoved: (targetTitle: string) => void;
};

type Feedback = { kind: 'success' | 'error'; text: string };
type MoveDirection = 'up' | 'down';

/** `ids` with `id` taken out and put back at `toIndex`. */
function moveId(ids: string[], id: string, toIndex: number): string[] {
  const rest = ids.filter((other) => other !== id);
  rest.splice(toIndex, 0, id);
  return rest;
}

/** Puts the ready rows in the order of `ordered`; every other row keeps its slot. */
function applyReadyOrder(items: Media[], ordered: Media[]): Media[] {
  let next = 0;
  return items.map((item) => (item.status === 'ready' ? (ordered[next++] ?? item) : item));
}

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

export function MediaList({ topicId, media, onMediaDeleted, topics, onMediaMoved }: MediaListProps) {
  const client = useApiClient();
  // A local copy in the API's order, so a title save or a reorder shows at once.
  const [items, setItems] = useState(media);
  const [syncedMedia, setSyncedMedia] = useState(media);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [movingItem, setMovingItem] = useState<Media | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const reordering = useRef(false);
  const focusAfterMove = useRef<{ id: string; direction: MoveDirection } | null>(null);
  const dict = useDict();
  const d = dict.admin.topics.media;

  if (media !== syncedMedia) {
    setSyncedMedia(media);
    setItems(media);
  }

  // Keep keyboard focus on the moved row: on the button just used, or on its
  // opposite when the row reached an end and that button became disabled.
  useEffect(() => {
    const target = focusAfterMove.current;
    if (!target) return;
    focusAfterMove.current = null;
    const buttons = Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>('button[data-move-id]') ?? [],
    ).filter((button) => button.dataset.moveId === target.id);
    const used = buttons.find((button) => button.dataset.moveDirection === target.direction);
    const other = buttons.find((button) => button.dataset.moveDirection !== target.direction);
    (used && !used.disabled ? used : other)?.focus();
  }, [items]);

  const readyIds = items.filter((item) => item.status === 'ready').map((item) => item.id);

  const handleDelete = async (id: string) => {
    if (!confirm(d.list.deleteConfirm)) return;

    setDeletingId(id);
    try {
      await client.adminMedia.delete(topicId, id);
      onMediaDeleted();
    } catch {
      alert(d.list.deleteFailed);
    } finally {
      setDeletingId(null);
    }
  };

  const saveTitle = async (mediaId: string, title: string | null): Promise<boolean> => {
    setFeedback(null);
    try {
      const updated = await client.adminMedia.updateMedia(topicId, mediaId, { title });
      setItems((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      setFeedback({ kind: 'success', text: title === null ? d.list.titleCleared : d.list.titleSaved });
      return true;
    } catch {
      setFeedback({ kind: 'error', text: d.list.titleSaveFailed });
      return false;
    }
  };

  /** Sends the whole ready order once; a stale list (`400`) is reloaded instead of applied. */
  const reorder = async (orderedIds: string[]) => {
    if (reordering.current) return;
    reordering.current = true;
    const previous = items;
    const byId = new Map(items.map((item) => [item.id, item]));
    setItems(applyReadyOrder(items, orderedIds.flatMap((id) => byId.get(id) ?? [])));
    setFeedback(null);
    try {
      const ordered = await client.adminMedia.reorderMedia(topicId, orderedIds);
      setItems((current) => applyReadyOrder(current, ordered));
      setFeedback({ kind: 'success', text: d.list.reorderSaved });
    } catch (err) {
      let reloaded: Media[] | null = null;
      if (err instanceof AdminMediaApiError && err.status === 400) {
        reloaded = await client.adminMedia.list(topicId).catch(() => null);
      }
      setItems(reloaded ?? previous);
      setFeedback({ kind: 'error', text: reloaded ? d.list.reorderStale : d.list.reorderFailed });
    } finally {
      reordering.current = false;
    }
  };

  const handleMove = (id: string, direction: MoveDirection) => {
    if (reordering.current) return;
    const toIndex = readyIds.indexOf(id) + (direction === 'up' ? -1 : 1);
    if (toIndex < 0 || toIndex >= readyIds.length) return;
    focusAfterMove.current = { id, direction };
    void reorder(moveId(readyIds, id, toIndex));
  };

  const handleDrop = (targetId: string) => {
    const sourceId = draggingId;
    setDraggingId(null);
    setDragOverId(null);
    if (!sourceId || sourceId === targetId) return;
    const toIndex = readyIds.indexOf(targetId);
    if (toIndex < 0 || !readyIds.includes(sourceId)) return;
    void reorder(moveId(readyIds, sourceId, toIndex));
  };

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-200 bg-zinc-50/50 py-12 dark:border-zinc-800 dark:bg-zinc-900/20">
        <svg className="h-8 w-8 text-zinc-300 dark:text-zinc-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
        <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">{d.list.empty}</p>
      </div>
    );
  }

  return (
    <>
    {feedback && (
      <p
        role={feedback.kind === 'error' ? 'alert' : 'status'}
        className={`mb-2 text-xs ${
          feedback.kind === 'error' ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'
        }`}
      >
        {feedback.text}
      </p>
    )}
    <ul ref={listRef} className="divide-y divide-zinc-100 rounded-2xl border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
      {items.map((item) => {
        const isReady = item.status === 'ready';
        const readyIndex = readyIds.indexOf(item.id);
        const displayName = item.title ?? mediaFileNameTitle(item.originalName);
        const isDropTarget = isReady && draggingId !== null && draggingId !== item.id;
        const isPdf = item.type === 'application/pdf';
        const isVideo = item.type.startsWith('video/');
        const isImage = item.type.startsWith('image/');
        
        return (
          <li
            key={item.id}
            onDragOver={isDropTarget ? (e) => {
              e.preventDefault();
              setDragOverId(item.id);
            } : undefined}
            onDrop={isDropTarget ? (e) => {
              e.preventDefault();
              handleDrop(item.id);
            } : undefined}
            className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 p-4 transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/50 ${
              draggingId === item.id ? 'opacity-50' : ''
            } ${isDropTarget && dragOverId === item.id ? 'ring-2 ring-inset ring-indigo-400' : ''}`}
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
                    setDraggingId(item.id);
                  }}
                  onDragEnd={() => {
                    setDraggingId(null);
                    setDragOverId(null);
                  }}
                  className="flex-shrink-0 cursor-grab text-zinc-300 hover:text-zinc-500 active:cursor-grabbing dark:text-zinc-600 dark:hover:text-zinc-400"
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M9 5a1.5 1.5 0 110 3 1.5 1.5 0 010-3zm6 0a1.5 1.5 0 110 3 1.5 1.5 0 010-3zM9 10.5a1.5 1.5 0 110 3 1.5 1.5 0 010-3zm6 0a1.5 1.5 0 110 3 1.5 1.5 0 010-3zM9 16a1.5 1.5 0 110 3 1.5 1.5 0 010-3zm6 0a1.5 1.5 0 110 3 1.5 1.5 0 010-3z" />
                  </svg>
                </span>
              )}
              <div className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg ${
                isPdf ? 'bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-400' :
                isVideo ? 'bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-400' :
                isImage ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400' :
                'bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400'
              }`}>
                {isPdf && (
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                  </svg>
                )}
                {isVideo && (
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                  </svg>
                )}
                {isImage && (
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                )}
                {!isPdf && !isVideo && !isImage && (
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                  </svg>
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                {isReady ? (
                  <MediaTitleField item={item} onSave={(title) => saveTitle(item.id, title)} />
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
                    onClick={() => handleMove(item.id, 'up')}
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
                    onClick={() => handleMove(item.id, 'down')}
                    disabled={readyIndex === readyIds.length - 1}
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
                  onClick={() => setMovingItem(item)}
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
                onClick={() => handleDelete(item.id)}
                disabled={deletingId === item.id}
                className="rounded-full p-2 text-zinc-400 hover:bg-zinc-100 hover:text-red-600 disabled:opacity-50 dark:hover:bg-zinc-800 dark:hover:text-red-400"
                title={d.list.delete}
              >
                {deletingId === item.id ? (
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
      })}
    </ul>
    {movingItem && (
      <MoveMediaDialog
        topicId={topicId}
        media={movingItem}
        topics={topics}
        onClose={() => setMovingItem(null)}
        onMoved={(targetTitle) => {
          setMovingItem(null);
          onMediaMoved(targetTitle);
        }}
      />
    )}
    </>
  );
}
