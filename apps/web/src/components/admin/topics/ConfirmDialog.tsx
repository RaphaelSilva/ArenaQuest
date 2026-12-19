'use client';

import { Button } from '@web/components/design-system';
import { useDict } from '@web/context/dict-context';

type ConfirmDialogProps = {
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
};

export function ConfirmDialog({ message, onConfirm, onCancel }: ConfirmDialogProps) {
  const dict = useDict();
  const d = dict.admin.topics.confirm;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Confirm action"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
    >
      <div className="w-full max-w-sm rounded-lg bg-white p-6 shadow-xl dark:bg-zinc-900">
        <p className="mb-4 text-sm text-zinc-700 dark:text-zinc-300">{message}</p>
        <div className="flex justify-end gap-3">
          <Button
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
