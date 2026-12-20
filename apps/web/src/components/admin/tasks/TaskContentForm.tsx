'use client';

import { useState, type FormEvent } from 'react';
import { FIELD_CLASS, MarkdownField } from '@web/components/admin/shared/MarkdownField';
import { SaveBar } from '@web/components/admin/shared/SaveBar';
import { Toast, useToast } from '@web/components/admin/shared/Toast';
import { useAdminTask } from '@web/context/admin-task-context';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import { useUnsavedChangesGuard } from '@web/hooks/use-unsaved-changes-guard';
import type { TaskDetail } from '@web/lib/admin-tasks-api';

const LABEL_CLASS = 'mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300';

/** What the tab owns and saves: nothing else ever travels in its `PATCH`. */
type ContentValues = { title: string; description: string };

/**
 * The *Conteúdo* tab: title and the Markdown description with *Escrever* /
 * *Visualizar*. The fields are keyed on the task id, so they are seeded when
 * a task is opened and never again — a refresh cannot wipe typed text.
 */
export function TaskContentForm() {
  const { task } = useAdminTask();
  if (!task) return null;
  return <ContentFields key={task.id} task={task} />;
}

function ContentFields({ task }: { task: TaskDetail }) {
  const client = useApiClient();
  const { refresh } = useAdminTask();
  const dict = useDict();
  const d = dict.admin.tasks;
  const { toast, showToast } = useToast();

  // The last saved values; the form is dirty while it differs from them.
  const [saved, setSaved] = useState<ContentValues>({ title: task.title, description: task.description ?? '' });
  const [title, setTitle] = useState(saved.title);
  const [description, setDescription] = useState(saved.description);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // A rename made outside this tab (the actions menu) reaches the context, not
  // these fields: follow it, so a later save here cannot send the old title
  // back. A title being typed is kept — it is still an unsaved edit.
  const [seenTitle, setSeenTitle] = useState(task.title);
  if (task.title !== seenTitle) {
    setSeenTitle(task.title);
    if (task.title !== saved.title) {
      if (title === saved.title) setTitle(task.title);
      setSaved({ ...saved, title: task.title });
    }
  }

  const dirty = title !== saved.title || description !== saved.description;
  useUnsavedChangesGuard(dirty, d.content.leaveConfirm);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!title.trim()) {
      setError(d.content.titleRequired);
      return;
    }
    setError('');
    setSaving(true);
    const sent: ContentValues = { title, description };
    try {
      // Only this tab's fields: `status` belongs to *Ajustes*.
      await client.adminTasks.update(task.id, { title: sent.title, description: sent.description });
      setSaved(sent);
      await refresh();
      showToast(d.content.saved, 'success');
    } catch {
      // The fields stay as typed; the API's error is a code, never shown raw.
      setError(d.errors.failedSave);
      showToast(d.errors.failedSave, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSave} className="flex min-w-0 flex-1 flex-col gap-5" noValidate>
      <div>
        <label htmlFor="task-title" className={LABEL_CLASS}>{d.detail.titleLabel}</label>
        <input
          id="task-title"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className={`min-h-11 ${FIELD_CLASS}`}
        />
      </div>

      <MarkdownField
        id="task-description"
        label={d.detail.descriptionLabel}
        value={description}
        onChange={setDescription}
        modeLabel={d.content.modeLabel}
        writeLabel={d.content.write}
        previewLabel={d.content.preview}
        previewEmpty={d.content.previewEmpty}
        previewTestId="task-description-preview"
      />

      {error && (
        <p role="alert" className="text-sm" style={{ color: 'var(--aq-error)' }}>{error}</p>
      )}

      <SaveBar dirty={dirty} saving={saving} unsavedLabel={d.content.unsaved} saveLabel={d.content.save} />

      {toast && <Toast toast={toast} />}
    </form>
  );
}
