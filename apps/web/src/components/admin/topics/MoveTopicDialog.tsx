'use client';

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from '@web/components/design-system';
import { useAdminTopics } from '@web/context/admin-topic-context';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import type { TopicNode } from '@web/lib/admin-topics-api';
import { MoveDestinationList } from './MoveDestinationList';
import type { ShowToast } from '@web/components/admin/shared/Toast';
import {
  descendantIdsOf,
  isCurrentPlacement,
  liveChildrenOf,
  liveNeighboursOf,
  movePosition,
  moveTargets,
  parentIdOf,
  type MoveWhere,
} from './topic-tree';

type MoveTopicDialogProps = {
  topic: Pick<TopicNode, 'id' | 'title'>;
  onClose: () => void;
  showToast: ShowToast;
};

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

/** The position select's values: `first`, `last`, or `after:<sibling id>`. */
const AFTER = 'after:';
const toWhere = (value: string): MoveWhere =>
  value === 'first' ? 'first' : value.startsWith(AFTER) ? { afterId: value.slice(AFTER.length) } : 'last';

/**
 * *Mover para…* (RFC 0029 §6): pick a destination — the root or any live
 * topic — then a position inside it, and send one
 * `POST /admin/topics/{id}/move`. It opens on the topic's current place, so
 * *Mover para cá* stays disabled until something differs. A `409` shows the
 * cycle message and keeps the dialog and its choices. Focus stays inside,
 * Escape and *Cancelar* close it, focus returns to the opener, and under
 * 640 px it fills the screen.
 */
export function MoveTopicDialog({ topic, onClose, showToast }: MoveTopicDialogProps) {
  const client = useApiClient();
  const { nodes, refresh } = useAdminTopics();
  const dict = useDict();
  const d = dict.admin.topics;
  const m = d.move;
  const ids = { heading: useId(), position: useId() };
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);

  const currentParentId = parentIdOf(nodes, topic.id);
  const [destinationId, setDestinationId] = useState<string | null>(currentParentId);
  const [position, setPosition] = useState(() => {
    const { previous } = liveNeighboursOf(nodes, topic.id);
    return previous ? `${AFTER}${previous.id}` : 'first';
  });
  const [moving, setMoving] = useState(false);
  const [error, setError] = useState('');

  const targets = useMemo(() => moveTargets(nodes), [nodes]);
  const descendantIds = useMemo(() => new Set(descendantIdsOf(nodes, topic.id)), [nodes, topic.id]);
  const siblings = useMemo(
    () => liveChildrenOf(nodes, destinationId).filter((n) => n.id !== topic.id),
    [nodes, destinationId, topic.id],
  );
  // A position naming a sibling that is not in this destination means last.
  const where = toWhere(position);
  const known = typeof where === 'string' || ('afterId' in where && siblings.some((n) => n.id === where.afterId));
  const selectValue = known ? position : 'last';
  const unchanged = isCurrentPlacement(nodes, topic.id, destinationId, toWhere(selectValue));
  const destinationTitle =
    destinationId === null ? m.root : nodes.find((n) => n.id === destinationId)?.title || d.untitledTopic;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    cancelRef.current?.focus();
    return () => {
      if (previous && previous.isConnected) previous.focus();
    };
  }, []);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      if (!moving) onClose();
      return;
    }
    if (event.key !== 'Tab' || !dialogRef.current) return;
    const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !dialogRef.current.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !dialogRef.current.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  }

  function chooseDestination(id: string | null) {
    setDestinationId(id);
    setPosition('last');
    setError('');
  }

  async function submit() {
    if (moving || unchanged) return;
    setMoving(true);
    setError('');
    try {
      await client.adminTopics.move(topic.id, movePosition(nodes, topic.id, destinationId, toWhere(selectValue)));
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      setError(message === 'WOULD_CYCLE' ? d.toast.moveCycle : message || d.toast.moveFailed);
      setMoving(false);
      return;
    }
    await refresh();
    showToast(m.moved, 'success');
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex bg-black/40 sm:items-center sm:justify-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !moving) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={ids.heading}
        onKeyDown={onKeyDown}
        className="flex h-dvh w-full min-w-0 flex-col p-4 shadow-xl sm:h-auto sm:max-h-[90dvh] sm:max-w-lg sm:rounded-lg sm:border sm:p-6"
        style={{ background: 'var(--aq-bg2)', borderColor: 'var(--aq-border2)' }}
      >
        <h2 id={ids.heading} className="text-lg font-semibold" style={{ color: 'var(--aq-text)' }}>
          {m.heading}
        </h2>
        <p className="mb-4 mt-1 break-words text-sm" style={{ color: 'var(--aq-text2)' }}>
          {m.topicLabel(topic.title || d.untitledTopic)}
        </p>

        <MoveDestinationList
          targets={targets}
          value={destinationId}
          onChange={chooseDestination}
          topicId={topic.id}
          descendantIds={descendantIds}
          currentParentId={currentParentId}
          disabled={moving}
        />

        <p className="mt-3 break-words text-sm font-medium" style={{ color: 'var(--aq-text)' }}>
          {m.destinationSummary(destinationTitle)}
        </p>

        <label htmlFor={ids.position} className="mb-1 mt-3 block text-sm font-medium" style={{ color: 'var(--aq-text2)' }}>
          {m.positionLabel}
        </label>
        <select
          id={ids.position}
          value={selectValue}
          disabled={moving}
          onChange={(e) => {
            setPosition(e.target.value);
            setError('');
          }}
          className="min-h-11 w-full min-w-0 rounded-lg border px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--aq-accent)]"
          style={{ background: 'var(--aq-bg2)', borderColor: 'var(--aq-border2)', color: 'var(--aq-text)' }}
        >
          <option value="first">{m.first}</option>
          {siblings.map((sibling) => (
            <option key={sibling.id} value={`${AFTER}${sibling.id}`}>
              {m.after(sibling.title || d.untitledTopic)}
            </option>
          ))}
          <option value="last">{m.last}</option>
        </select>

        {error && (
          <p role="alert" className="mt-3 text-sm" style={{ color: 'var(--aq-error)' }}>
            {error}
          </p>
        )}

        <div className="mt-4 flex justify-end gap-3">
          <Button
            ref={cancelRef}
            type="button"
            variant="secondary"
            size="md"
            className="min-h-11"
            onClick={onClose}
            disabled={moving}
          >
            {m.cancel}
          </Button>
          <Button
            type="button"
            variant="primary"
            size="md"
            className="min-h-11"
            onClick={() => void submit()}
            disabled={moving || unchanged}
            isLoading={moving}
          >
            {moving ? m.moving : m.confirm}
          </Button>
        </div>
      </div>
    </div>
  );
}
