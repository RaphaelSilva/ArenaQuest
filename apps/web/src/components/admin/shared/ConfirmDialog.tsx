'use client';

import { useEffect, useId, useRef } from 'react';
import { Button } from '@web/components/design-system';
import { useDict } from '@web/context/dict-context';

type ConfirmDialogProps = {
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
};

/**
 * The question asked before an action that cannot be undone. The dialog is
 * named by its own question, so it reads in the build's language. Focus moves
 * to *Cancelar* when it opens — the safe answer, and the keyboard is then
 * inside the dialog, not on the control behind it — Escape cancels, and focus
 * goes back to where it was when the dialog closes, if that control is still
 * on the page.
 */
export function ConfirmDialog({ message, onConfirm, onCancel }: ConfirmDialogProps) {
  const dict = useDict();
  const d = dict.admin.topics.confirm;
  const messageId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelRef.current?.focus();
    return () => {
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={messageId}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <div className="w-full max-w-sm rounded-lg bg-white p-6 shadow-xl dark:bg-zinc-900">
        <p id={messageId} className="mb-4 text-sm text-zinc-700 dark:text-zinc-300">{message}</p>
        <div className="flex justify-end gap-3">
          <Button
            ref={cancelRef}
            onClick={onCancel}
            variant="secondary"
            size="md"
            className="min-h-11"
          >
            {d.cancelButton}
          </Button>
          <Button
            onClick={onConfirm}
            variant="danger"
            size="md"
            className="min-h-11"
          >
            {d.confirmButton}
          </Button>
        </div>
      </div>
    </div>
  );
}
