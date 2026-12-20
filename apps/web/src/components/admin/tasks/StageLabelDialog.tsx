'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@web/components/design-system';
import { useDict } from '@web/context/dict-context';

type StageLabelDialogProps = {
  /** The stage's current label for *Renomear*; `null` for *Nova etapa*. */
  initialLabel: string | null;
  /** Sends the trimmed label; a rejection keeps the dialog open with `failedMessage`. */
  onSubmit: (label: string) => Promise<void>;
  /** Shown when `onSubmit` rejects. */
  failedMessage: string;
  onClose: () => void;
};

/**
 * The one label dialog of the *Etapas* tab, for *Nova etapa* and *Renomear*:
 * a required field, trimmed. An empty label is refused here, before any
 * request; an unchanged one closes without a request.
 */
export function StageLabelDialog({ initialLabel, onSubmit, failedMessage, onClose }: StageLabelDialogProps) {
  const dict = useDict();
  const d = dict.admin.tasks.stages;
  const renaming = initialLabel !== null;

  const [label, setLabel] = useState(initialLabel ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    const next = label.trim();
    if (!next) {
      setError(d.labelRequired);
      return;
    }
    if (next === initialLabel) {
      onClose();
      return;
    }
    setError('');
    setSaving(true);
    try {
      await onSubmit(next);
      onClose();
    } catch {
      // The API's error is a code, never shown raw.
      setError(failedMessage);
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="stg-heading"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !saving) onClose();
      }}
    >
      <div
        className="w-full max-w-sm rounded-lg border p-6 shadow-xl"
        style={{ background: 'var(--aq-bg2)', borderColor: 'var(--aq-border2)' }}
      >
        <h2 id="stg-heading" className="mb-4 text-lg font-semibold" style={{ color: 'var(--aq-text)' }}>
          {renaming ? d.renameHeading : d.newHeading}
        </h2>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label htmlFor="stg-label" className="mb-1 block text-sm font-medium" style={{ color: 'var(--aq-text2)' }}>
              {d.labelField}
            </label>
            <input
              id="stg-label"
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              onFocus={(e) => e.target.select()}
              aria-invalid={error ? true : undefined}
              className="min-h-11 w-full rounded border border-zinc-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-50"
              autoFocus
            />
          </div>

          {error && <p role="alert" className="text-sm" style={{ color: 'var(--aq-error)' }}>{error}</p>}

          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" onClick={onClose} variant="secondary" size="md" className="min-h-11" disabled={saving}>
              {d.cancel}
            </Button>
            <Button type="submit" variant="primary" size="md" className="min-h-11" disabled={saving} isLoading={saving}>
              {renaming ? d.renameSubmit : d.createSubmit}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
