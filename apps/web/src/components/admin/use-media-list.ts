'use client';

import { useEffect, useRef, useState } from 'react';
import { useApiClient } from '@web/context/auth-context';
import { AdminMediaApiError, type Media } from '@web/lib/admin-media-api';
import { useDict } from '@web/context/dict-context';

export type MediaListFeedback = { kind: 'success' | 'error'; text: string };
export type MoveDirection = 'up' | 'down';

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

/**
 * Everything the admin media list does, apart from how a row looks: the local
 * copy of the list, title save, optimistic reorder with its stale-list reload,
 * drag state, delete and the item being moved to another topic. The desktop
 * row and the phone row are two presentations of this one owner.
 */
export function useMediaList(topicId: string, media: Media[], onMediaDeleted: () => void) {
  const client = useApiClient();
  // A local copy in the API's order, so a title save or a reorder shows at once.
  const [items, setItems] = useState(media);
  const [syncedMedia, setSyncedMedia] = useState(media);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [movingItem, setMovingItem] = useState<Media | null>(null);
  const [feedback, setFeedback] = useState<MediaListFeedback | null>(null);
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

  const handleDragStart = (id: string) => setDraggingId(id);

  const handleDragEnd = () => {
    setDraggingId(null);
    setDragOverId(null);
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

  return {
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
  };
}
