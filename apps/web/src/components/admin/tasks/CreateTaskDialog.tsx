'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@web/components/design-system';
import { useDict } from '@web/context/dict-context';

type CreateTaskDialogProps = {
  /** Creates the task and opens it; a rejection keeps the dialog open with an error. */
  onSubmit: (title: string) => Promise<void>;
  onClose: () => void;
};

/**
 * *Nova tarefa*: the title is asked before anything is created — no task is
 * born with a placeholder name. An empty title is refused without a request.
 */
export function CreateTaskDialog({ onSubmit, onClose }: CreateTaskDialogProps) {
  const dict = useDict();
  const d = dict.admin.tasks;

  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const next = title.trim();
    if (!next) {
      setError(d.content.titleRequired);
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      await onSubmit(next);
    } catch {
      // The API's error is a code, never shown raw.
      setError(d.errors.failedCreate);
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ctk-heading"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !submitting) onClose();
      }}
    >
      <div
        className="w-full max-w-sm rounded-lg border p-6 shadow-xl"
        style={{ background: 'var(--aq-bg2)', borderColor: 'var(--aq-border2)' }}
      >
        <h2 id="ctk-heading" className="mb-4 text-lg font-semibold" style={{ color: 'var(--aq-text)' }}>
          {d.start.createHeading}
        </h2>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label htmlFor="ctk-title" className="mb-1 block text-sm font-medium" style={{ color: 'var(--aq-text2)' }}>
              {d.detail.titleLabel}
            </label>
            <input
              id="ctk-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={d.start.createPlaceholder}
              className="min-h-11 w-full rounded border border-zinc-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-50"
              autoFocus
            />
          </div>

          {error && <p role="alert" className="text-sm" style={{ color: 'var(--aq-error)' }}>{error}</p>}

          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" onClick={onClose} variant="secondary" size="md" className="min-h-11" disabled={submitting}>
              {d.confirm.cancelButton}
            </Button>
            <Button type="submit" variant="primary" size="md" className="min-h-11" disabled={submitting} isLoading={submitting}>
              {d.start.createSubmit}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
