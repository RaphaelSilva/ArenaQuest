'use client';

import React, { useRef, useState } from 'react';
import { useApiClient } from '@web/context/auth-context';
import { useAdminTopics } from '@web/context/admin-topic-context';
import { useDict } from '@web/context/dict-context';
import type { TopicNode } from '@web/lib/admin-topics-api';
import type { ShowToast } from './Toast';

export type DropPosition = 'before' | 'child' | 'after';

function getDropPosition(e: React.DragEvent<HTMLElement>): DropPosition {
  const rect = e.currentTarget.getBoundingClientRect();
  const height = rect.height || 1;
  // Use a fallback for clientY to handle environments where it might be in different places
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const clientY = e.clientY ?? (e as any).nativeEvent?.clientY ?? 0;
  const ratio = (clientY - rect.top) / height;
  if (ratio < 0.35) return 'before';
  if (ratio > 0.65) return 'after';
  return 'child';
}

/**
 * The two ways the tree moves a topic, moved out of the page as they were:
 * drag-and-drop on desktop and the phone *⇅* mode (▲▼ among siblings on a
 * pending copy of the list, tap another row to pick a parent, ✓ to send).
 */
export function useTopicMove(showToast: ShowToast) {
  const client = useApiClient();
  const { nodes, refresh } = useAdminTopics();
  const dict = useDict();
  const d = dict.admin.topics;

  // Drag and drop
  const draggingIdRef = useRef<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; position: DropPosition } | null>(null);

  // Mobile reordering
  const [movingNodeId, setMovingNodeId] = useState<string | null>(null);
  const [pendingNodes, setPendingNodes] = useState<TopicNode[] | null>(null);
  const [targetParentId, setTargetParentId] = useState<string | null>(null);

  // Active nodes (pending reorder or actual)
  const activeNodes = pendingNodes ?? nodes;

  function moveNodeLocally(nodeId: string, direction: 'up' | 'down') {
    const base = pendingNodes ?? nodes;
    const node = base.find((n) => n.id === nodeId);
    if (!node) return;

    const siblings = base
      .filter((n) => n.parentId === node.parentId)
      .sort((a, b) => a.order - b.order);
    const idx = siblings.findIndex((n) => n.id === nodeId);
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;

    if (swapIdx < 0 || swapIdx >= siblings.length) return;

    const swapNode = siblings[swapIdx];
    const updated = base.map((n) => {
      if (n.id === nodeId) return { ...n, order: swapNode.order };
      if (n.id === swapNode.id) return { ...n, order: node.order };
      return n;
    });

    setPendingNodes(updated);
  }

  async function confirmMove() {
    if (!movingNodeId || !pendingNodes) return;
    const node = pendingNodes.find((n) => n.id === movingNodeId);
    if (!node) return;

    const newParentId = targetParentId !== undefined ? targetParentId : node.parentId;

    setMovingNodeId(null);
    setPendingNodes(null);
    setTargetParentId(null);

    try {
      await client.adminTopics.move(movingNodeId, {
        newParentId,
        newSortOrder: node.order,
      });
      await refresh();
      showToast(d.toast.orderSaved, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : d.toast.moveFailed, 'error');
    }
  }

  function cancelMove() {
    setMovingNodeId(null);
    setPendingNodes(null);
    setTargetParentId(null);
  }

  function handleDragStart(nodeId: string) {
    return (e: React.DragEvent) => {
      draggingIdRef.current = nodeId;
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    };
  }

  function handleDragOver(node: TopicNode) {
    return (e: React.DragEvent<HTMLElement>) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      const position = getDropPosition(e);
      setDropTarget({ id: node.id, position });
    };
  }

  function handleDragLeave() {
    setDropTarget(null);
  }

  function handleDragEnd() {
    draggingIdRef.current = null;
    setDropTarget(null);
  }

  function handleDrop(targetNode: TopicNode) {
    return async (e: React.DragEvent<HTMLElement>) => {
      e.preventDefault();
      const sourceId = draggingIdRef.current;
      draggingIdRef.current = null;
      const position = getDropPosition(e);
      setDropTarget(null);

      if (!sourceId || sourceId === targetNode.id) return;

      try {
        let moveArgs: { newParentId: string | null; newSortOrder?: number };
        if (position === 'child') {
          moveArgs = { newParentId: targetNode.id };
        } else if (position === 'before') {
          moveArgs = { newParentId: targetNode.parentId, newSortOrder: targetNode.order };
        } else {
          moveArgs = { newParentId: targetNode.parentId, newSortOrder: targetNode.order + 1 };
        }
        await client.adminTopics.move(sourceId, moveArgs);
        await refresh();
      } catch (err) {
        const msg = err instanceof Error ? err.message : d.toast.moveFailed;
        showToast(
          msg === 'WOULD_CYCLE' ? d.toast.moveCycle : msg,
          'error',
        );
      }
    };
  }

  return {
    activeNodes,
    dropTarget,
    movingNodeId,
    targetParentId,
    startMoving: setMovingNodeId,
    setTargetParentId,
    moveNodeLocally,
    confirmMove,
    cancelMove,
    handleDragStart,
    handleDragOver,
    handleDragLeave,
    handleDragEnd,
    handleDrop,
  };
}

export type TopicMove = ReturnType<typeof useTopicMove>;
