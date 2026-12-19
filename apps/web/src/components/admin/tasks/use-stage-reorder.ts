'use client';

import { useEffect, useRef, useState, type DragEvent } from 'react';
import type { ShowToast } from '@web/components/admin/shared/Toast';
import type { DropEdge, RowDrag } from '@web/components/admin/topics/use-sibling-reorder';
import { useAdminTask } from '@web/context/admin-task-context';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import { AdminTasksApiError, type TaskStage } from '@web/lib/admin-tasks-api';

export type StageReorder = {
  /** The stages as shown: the server's order, or the one just asked for while its request is out. */
  stages: TaskStage[];
  /** `false` on the first stage. */
  canMoveUp: (stage: TaskStage) => boolean;
  /** `false` on the last stage. */
  canMoveDown: (stage: TaskStage) => boolean;
  moveUp: (stage: TaskStage) => void;
  moveDown: (stage: TaskStage) => void;
  /** The native drag wiring of a row. */
  dragFor: (stage: TaskStage) => RowDrag;
};

function edgeOf(event: DragEvent<HTMLElement>): DropEdge {
  const rect = event.currentTarget.getBoundingClientRect();
  return event.clientY > rect.top + rect.height / 2 ? 'after' : 'before';
}

/** The stages of a task detail in their saved order. */
export function orderedStages(stages: readonly TaskStage[]): TaskStage[] {
  return [...stages].sort((a, b) => a.order - b.order);
}

/**
 * Reordering a task's stages: up, down and native drag, each one
 * `POST /admin/tasks/{id}/stages/reorder` carrying **every** stage id in the
 * new order, then a re-read of the task. The list shows the new order while
 * the request is out; a failure re-reads the task, so the list shows the
 * server's order again, and says why. Nothing is sent for a drop that changes
 * nothing. After an up/down the row's menu button takes focus back, so the
 * keyboard can keep going.
 */
export function useStageReorder(showToast: ShowToast): StageReorder {
  const client = useApiClient();
  const { task, refresh } = useAdminTask();
  const dict = useDict();
  const d = dict.admin.tasks.stages;

  const busy = useRef(false);
  const draggingRef = useRef<string | null>(null);
  const [pendingOrder, setPendingOrder] = useState<string[] | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; edge: DropEdge } | null>(null);
  const [refocusId, setRefocusId] = useState<string | null>(null);

  useEffect(() => {
    if (!refocusId) return;
    setRefocusId(null);
    if (document.activeElement && document.activeElement !== document.body) return;
    const row = Array.from(document.querySelectorAll<HTMLElement>('[data-stage-row]')).find(
      (el) => el.dataset.stageRow === refocusId,
    );
    row?.querySelector<HTMLElement>('button[aria-haspopup="menu"]')?.focus();
  }, [refocusId]);

  const saved = orderedStages(task?.stages ?? []);
  const stages = pendingOrder
    ? pendingOrder.flatMap((id) => saved.find((s) => s.id === id) ?? [])
    : saved;
  const ids = stages.map((s) => s.id);

  async function send(next: string[], refocus: string | null) {
    if (!task || busy.current || next.join() === ids.join()) return;
    busy.current = true;
    setPendingOrder(next);
    try {
      await client.adminTasks.reorderStages(task.id, next);
      await refresh();
      showToast(d.orderSaved, 'success');
      if (refocus) setRefocusId(refocus);
    } catch (err) {
      await refresh();
      const mismatch = err instanceof AdminTasksApiError && err.code === 'STAGE_SET_MISMATCH';
      showToast(mismatch ? d.errorSetMismatch : d.reorderFailed, 'error');
    } finally {
      setPendingOrder(null);
      busy.current = false;
    }
  }

  function step(stage: TaskStage, by: -1 | 1) {
    const from = ids.indexOf(stage.id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= ids.length) return;
    const next = [...ids];
    [next[from], next[to]] = [next[to], next[from]];
    void send(next, stage.id);
  }

  function endDrag() {
    draggingRef.current = null;
    setDraggingId(null);
    setDrop(null);
  }

  function dragFor(stage: TaskStage): RowDrag {
    return {
      dragging: draggingId === stage.id,
      dropEdge: drop?.id === stage.id ? drop.edge : null,
      onDragStart: (event) => {
        draggingRef.current = stage.id;
        setDraggingId(stage.id);
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', stage.id);
        }
      },
      onDragEnd: endDrag,
      onDragOver: (event) => {
        const sourceId = draggingRef.current;
        if (!sourceId || sourceId === stage.id) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
        const edge = edgeOf(event);
        setDrop((current) => (current?.id === stage.id && current.edge === edge ? current : { id: stage.id, edge }));
      },
      onDragLeave: () => setDrop((current) => (current?.id === stage.id ? null : current)),
      onDrop: (event) => {
        event.preventDefault();
        const sourceId = draggingRef.current;
        const edge = edgeOf(event);
        endDrag();
        if (!sourceId || sourceId === stage.id || !ids.includes(sourceId)) return;
        const next = ids.filter((id) => id !== sourceId);
        next.splice(next.indexOf(stage.id) + (edge === 'after' ? 1 : 0), 0, sourceId);
        void send(next, null);
      },
    };
  }

  return {
    stages,
    canMoveUp: (stage) => ids.indexOf(stage.id) > 0,
    canMoveDown: (stage) => ids.indexOf(stage.id) >= 0 && ids.indexOf(stage.id) < ids.length - 1,
    moveUp: (stage) => step(stage, -1),
    moveDown: (stage) => step(stage, 1),
    dragFor,
  };
}
