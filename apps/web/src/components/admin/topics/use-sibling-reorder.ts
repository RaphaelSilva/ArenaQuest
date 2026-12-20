'use client';

import { useEffect, useRef, useState, type DragEvent } from 'react';
import { useAdminTopics } from '@web/context/admin-topic-context';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import type { TopicNode } from '@web/lib/admin-topics-api';
import type { ShowToast } from '@web/components/admin/shared/Toast';
import { isArchivedTopic } from './use-archive-topic';
import { isCurrentPlacement, liveNeighboursOf, movePosition, parentIdOf, type MoveWhere } from './topic-tree';

/** Which edge of a row a dragged sibling would land on. */
export type DropEdge = 'before' | 'after';

/** The native drag wiring of one live row. */
export type RowDrag = {
  /** This row is the one being dragged. */
  dragging: boolean;
  /** The edge a drop here would land on, while a sibling hovers over the row. */
  dropEdge: DropEdge | null;
  onDragStart: (event: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
  onDragOver: (event: DragEvent<HTMLElement>) => void;
  onDragLeave: () => void;
  onDrop: (event: DragEvent<HTMLElement>) => void;
};

export type SiblingReorder = {
  /** `false` on the first live sibling, and on an archived topic. */
  canMoveUp: (topic: TopicNode) => boolean;
  /** `false` on the last live sibling, and on an archived topic. */
  canMoveDown: (topic: TopicNode) => boolean;
  /** Moves a topic before its previous live sibling. */
  moveUp: (topic: TopicNode) => void;
  /** Moves a topic after its next live sibling. */
  moveDown: (topic: TopicNode) => void;
  /** The drag wiring of a row; `undefined` for an archived topic, which takes no part. */
  dragFor: (topic: TopicNode) => RowDrag | undefined;
};

function edgeOf(event: DragEvent<HTMLElement>): DropEdge {
  const rect = event.currentTarget.getBoundingClientRect();
  return event.clientY > rect.top + rect.height / 2 ? 'after' : 'before';
}

/**
 * Reordering among siblings — one parent's children, or the roots: up, down
 * and native drag, each one `POST /admin/topics/{id}/move` whose position
 * comes from `movePosition`, then a list refresh. Nothing is sent for a drop
 * that changes nothing. A failure re-reads the list, so it shows the server's
 * order again, and says why. After an up/down the row's menu button takes
 * focus back, so the keyboard can keep going.
 */
export function useSiblingReorder(showToast: ShowToast): SiblingReorder {
  const client = useApiClient();
  const { nodes, refresh } = useAdminTopics();
  const dict = useDict();
  const d = dict.admin.topics;

  const busy = useRef(false);
  const draggingRef = useRef<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; edge: DropEdge } | null>(null);
  const [refocusId, setRefocusId] = useState<string | null>(null);

  useEffect(() => {
    if (!refocusId) return;
    setRefocusId(null);
    if (document.activeElement && document.activeElement !== document.body) return;
    const row = Array.from(document.querySelectorAll<HTMLElement>('[data-topic-row]')).find(
      (el) => el.dataset.topicRow === refocusId,
    );
    row?.querySelector<HTMLElement>('button[aria-haspopup="menu"]')?.focus();
  }, [refocusId]);

  async function place(topicId: string, where: MoveWhere, refocus: boolean) {
    const parentId = parentIdOf(nodes, topicId);
    if (busy.current || isCurrentPlacement(nodes, topicId, parentId, where)) return;
    busy.current = true;
    try {
      await client.adminTopics.move(topicId, movePosition(nodes, topicId, parentId, where));
      await refresh();
      showToast(d.toast.orderSaved, 'success');
      if (refocus) setRefocusId(topicId);
    } catch {
      await refresh();
      showToast(d.move.reorderFailed, 'error');
    } finally {
      busy.current = false;
    }
  }

  const neighbours = (topic: TopicNode) =>
    isArchivedTopic(topic) ? { previous: null, next: null } : liveNeighboursOf(nodes, topic.id);

  function endDrag() {
    draggingRef.current = null;
    setDraggingId(null);
    setDrop(null);
  }

  function dragFor(topic: TopicNode): RowDrag | undefined {
    if (isArchivedTopic(topic)) return undefined;
    return {
      dragging: draggingId === topic.id,
      dropEdge: drop?.id === topic.id ? drop.edge : null,
      onDragStart: (event) => {
        draggingRef.current = topic.id;
        setDraggingId(topic.id);
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', topic.id);
        }
      },
      onDragEnd: endDrag,
      onDragOver: (event) => {
        const sourceId = draggingRef.current;
        if (!sourceId || sourceId === topic.id) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
        const edge = edgeOf(event);
        setDrop((current) => (current?.id === topic.id && current.edge === edge ? current : { id: topic.id, edge }));
      },
      onDragLeave: () => setDrop((current) => (current?.id === topic.id ? null : current)),
      onDrop: (event) => {
        event.preventDefault();
        const sourceId = draggingRef.current;
        const edge = edgeOf(event);
        endDrag();
        // Only among siblings: another parent is *Mover para…*'s job.
        if (!sourceId || sourceId === topic.id) return;
        if (parentIdOf(nodes, sourceId) !== parentIdOf(nodes, topic.id)) return;
        void place(sourceId, edge === 'after' ? { afterId: topic.id } : { beforeId: topic.id }, false);
      },
    };
  }

  return {
    canMoveUp: (topic) => neighbours(topic).previous !== null,
    canMoveDown: (topic) => neighbours(topic).next !== null,
    moveUp: (topic) => {
      const { previous } = neighbours(topic);
      if (previous) void place(topic.id, { beforeId: previous.id }, true);
    },
    moveDown: (topic) => {
      const { next } = neighbours(topic);
      if (next) void place(topic.id, { afterId: next.id }, true);
    },
    dragFor,
  };
}
