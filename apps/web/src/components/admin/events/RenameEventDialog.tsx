'use client';

import { useState, type FormEvent } from 'react';
import type { ShowToast } from '@web/components/admin/shared/Toast';
import { Button } from '@web/components/design-system';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import type { AdminEvent } from '@web/lib/admin-events-api';

type RenameEventDialogProps = {
  event: Pick<AdminEvent, 'id' | 'title'>;
  onClose: () => void;
  showToast: ShowToast;
  /** Receives the renamed event the API returned. */
  onRenamed: (event: AdminEvent) => void;
};

/**
 * *Renomear*: one field, one `PATCH /admin/events/{id}` whose body is the
 * title alone, then the returned event goes to `onRenamed`. An unchanged title
 * closes without a request.
 */
export function RenameEventDialog({ event, onClose, showToast, onRenamed }: RenameEventDialogProps) {
  const client = useApiClient();
  const dict = useDict();
  const d = dict.admin.events;

  const [title, setTitle] = useState(event.title);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    const next = title.trim();
    if (!next) {
      setError(d.form.requiredTitle);
      return;
    }
    if (next === event.title) {
      onClose();
      return;
    }
    setError('');
    setSaving(true);
    try {
      onRenamed(await client.adminEvents.update(event.id, { title: next }));
      showToast(d.actions.eventRenamed, 'success');
      onClose();
    } catch {
      // The API's error is a code, never shown raw.
      setError(d.actions.errorRename);
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="rev-heading"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !saving) onClose();
      }}
    >
      <div
        className="w-full max-w-sm rounded-lg border p-6 shadow-xl"
        style={{ background: 'var(--aq-bg2)', borderColor: 'var(--aq-border2)' }}
      >
        <h2 id="rev-heading" className="mb-4 text-lg font-semibold" style={{ color: 'var(--aq-text)' }}>
          {d.actions.renameHeading}
        </h2>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label htmlFor="rev-title" className="mb-1 block text-sm font-medium" style={{ color: 'var(--aq-text2)' }}>
              {d.actions.renameLabel}
            </label>
            <input
              id="rev-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onFocus={(e) => e.target.select()}
              className="min-h-11 w-full rounded border border-zinc-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-50"
              autoFocus
            />
          </div>
          {error && <p role="alert" className="text-sm" style={{ color: 'var(--aq-error)' }}>{error}</p>}
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" onClick={onClose} variant="secondary" size="md" className="min-h-11" disabled={saving}>
              {d.actions.renameCancel}
            </Button>
            <Button type="submit" variant="primary" size="md" className="min-h-11" disabled={saving} isLoading={saving}>
              {d.actions.renameSave}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
