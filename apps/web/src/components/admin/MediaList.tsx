'use client';

import { useState } from 'react';
import type { Media } from '@web/lib/admin-media-api';
import { useDict } from '@web/context/dict-context';
import type { TopicNode } from '@web/lib/admin-topics-api';
import { MediaListPhoneRow } from './MediaListPhoneRow';
import { MediaListRow, type MediaListRowProps } from './MediaListRow';
import { MoveMediaDialog } from './MoveMediaDialog';
import { useMediaList } from './use-media-list';
import { useWideLayout } from './use-wide-layout';

type MediaListProps = {
  topicId: string;
  media: Media[];
  onMediaDeleted: () => void;
  /** The topic tree the page already holds, offered as move targets. */
  topics: TopicNode[];
  /** Called after a move succeeded, with the destination's title, so the page reloads and confirms. */
  onMediaMoved: (targetTitle: string) => void;
};

/**
 * The admin media list of one topic. The behaviour lives in `useMediaList`;
 * this component mounts one row layout at a time — `MediaListRow` from 640 px,
 * `MediaListPhoneRow` below it — so a row never carries a hidden second set of
 * controls.
 */
export function MediaList({ topicId, media, onMediaDeleted, topics, onMediaMoved }: MediaListProps) {
  const {
    items,
    readyIds,
    feedback,
    deletingId,
    movingItem,
    setMovingItem,
    draggingId,
    dragOverId,
    setDragOverId,
    listRef,
    handleDelete,
    saveTitle,
    handleMove,
    handleDragStart,
    handleDragEnd,
    handleDrop,
  } = useMediaList(topicId, media, onMediaDeleted);
  const wide = useWideLayout();
  // Phone layout only: shows move up / move down on every ready row.
  const [reorderMode, setReorderMode] = useState(false);
  const dict = useDict();
  const d = dict.admin.topics.media;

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
    {!wide && readyIds.length > 1 && (
      <div className="mb-2 flex justify-end">
        <button
          type="button"
          aria-pressed={reorderMode}
          onClick={() => setReorderMode((on) => !on)}
          className="flex min-h-11 items-center rounded-lg border px-4 text-sm font-medium transition-colors duration-150"
          style={{
            borderColor: reorderMode ? 'var(--aq-accent)' : 'var(--aq-border2)',
            background: reorderMode ? 'var(--aq-accent-glow)' : 'transparent',
            color: reorderMode ? 'var(--aq-accent)' : 'var(--aq-text2)',
          }}
        >
          {d.list.reorderToggle}
        </button>
      </div>
    )}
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
        const row: MediaListRowProps = {
          item,
          readyIndex: readyIds.indexOf(item.id),
          readyCount: readyIds.length,
          deleting: deletingId === item.id,
          onSaveTitle: (title) => saveTitle(item.id, title),
          onMove: (direction) => handleMove(item.id, direction),
          onMoveToTopic: () => setMovingItem(item),
          onDelete: () => void handleDelete(item.id),
        };
        return wide ? (
          <MediaListRow
            key={item.id}
            {...row}
            draggingId={draggingId}
            dragOver={dragOverId === item.id}
            onDragStart={() => handleDragStart(item.id)}
            onDragEnd={handleDragEnd}
            onDragOverRow={() => setDragOverId(item.id)}
            onDropOnRow={() => handleDrop(item.id)}
          />
        ) : (
          <MediaListPhoneRow key={item.id} {...row} reorderMode={reorderMode} />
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
