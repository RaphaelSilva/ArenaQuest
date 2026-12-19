'use client';

import { useCallback, useState, type FormEvent } from 'react';
import { TagCombobox, type TagChipValue } from '@web/components/admin/TagCombobox';
import { MarkdownViewer } from '@web/components/catalog/MarkdownViewer';
import { Button } from '@web/components/design-system';
import { useAdminTopics } from '@web/context/admin-topic-context';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import { useUnsavedChangesGuard } from '@web/hooks/use-unsaved-changes-guard';
import type { TopicNode } from '@web/lib/admin-topics-api';
import { Toast, useToast } from './Toast';

const LABEL_CLASS = 'mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300';
const FIELD_CLASS = 'w-full rounded border border-zinc-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-50';

/** What the tab owns and saves: nothing else ever travels in its `PATCH`. */
type ContentValues = { title: string; content: string; tags: string[] };

function valuesOf(topic: TopicNode): ContentValues {
  return { title: topic.title, content: topic.content ?? '', tags: topic.tags.map((t) => t.name) };
}

function sameValues(a: ContentValues, b: ContentValues): boolean {
  return a.title === b.title
    && a.content === b.content
    && a.tags.length === b.tags.length
    && a.tags.every((name, i) => name === b.tags[i]);
}

/**
 * The *Conteúdo* tab: title, Markdown with *Escrever* / *Visualizar*, tags.
 * The fields are keyed on the topic id, so they are seeded when a topic is
 * opened and never again — a list refresh cannot wipe typed text.
 */
export function TopicContentForm() {
  const { topic } = useAdminTopics();
  if (!topic) return null;
  return <ContentFields key={topic.id} topic={topic} />;
}

function ContentFields({ topic }: { topic: TopicNode }) {
  const client = useApiClient();
  const { refresh } = useAdminTopics();
  const dict = useDict();
  const d = dict.admin.topics;
  const { toast, showToast } = useToast();

  // The last saved values; the form is dirty while it differs from them.
  const [saved, setSaved] = useState<ContentValues>(() => valuesOf(topic));
  const [title, setTitle] = useState(saved.title);
  const [content, setContent] = useState(saved.content);
  const [tags, setTags] = useState<TagChipValue[]>(() => saved.tags.map((name) => ({ name, isNew: false })));
  const [mode, setMode] = useState<'write' | 'preview'>('write');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // A rename made outside this tab (the topic actions menu) reaches the list,
  // not these fields: follow it, so a later save here cannot send the old title
  // back. A title being typed is kept — it is still an unsaved edit.
  const [seenTitle, setSeenTitle] = useState(topic.title);
  if (topic.title !== seenTitle) {
    setSeenTitle(topic.title);
    if (topic.title !== saved.title) {
      if (title === saved.title) setTitle(topic.title);
      setSaved({ ...saved, title: topic.title });
    }
  }

  const current: ContentValues = { title, content, tags: tags.map((t) => t.name) };
  const dirty = !sameValues(current, saved);
  useUnsavedChangesGuard(dirty, d.content.leaveConfirm);

  const searchTags = useCallback(
    (q: string) => client.adminTags.list({ q, limit: 10 }),
    [client],
  );

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!title.trim()) {
      setError(d.form.titleRequired);
      return;
    }
    setError('');
    setSaving(true);
    const sent = current;
    try {
      // Only this tab's fields: `status`, `visibility`, `estimatedMinutes` and
      // `prerequisiteIds` belong to *Ajustes*, and tags travel by name.
      await client.adminTopics.update(topic.id, { title: sent.title, content: sent.content, tags: sent.tags });
      setSaved(sent);
      setTags((chips) => chips.map((chip) => ({ ...chip, isNew: false })));
      await refresh();
      showToast(d.toast.changesSaved, 'success');
    } catch (err) {
      // The fields stay as typed; only the message explains the failure.
      setError(err instanceof Error ? err.message : d.toast.failedSave);
    } finally {
      setSaving(false);
    }
  }

  const modeButton = (value: 'write' | 'preview', label: string) => (
    <button
      type="button"
      aria-pressed={mode === value}
      onClick={() => setMode(value)}
      className="flex min-h-11 items-center rounded-md px-3 text-sm font-medium transition-colors duration-150"
      style={{
        background: mode === value ? 'var(--aq-accent-glow)' : 'transparent',
        color: mode === value ? 'var(--aq-accent)' : 'var(--aq-text2)',
      }}
    >
      {label}
    </button>
  );

  return (
    <form onSubmit={handleSave} className="flex min-w-0 flex-1 flex-col gap-5" noValidate>
      <div>
        <label htmlFor="tc-title" className={LABEL_CLASS}>{d.detail.titleLabel}</label>
        <input
          id="tc-title"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className={`min-h-11 ${FIELD_CLASS}`}
        />
      </div>

      {/* Takes the height the other fields leave, with a floor so it never collapses. */}
      <div className="flex min-h-64 flex-1 flex-col">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="tc-content" className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            {d.detail.contentLabel}
          </label>
          <div
            role="group"
            aria-label={d.content.modeLabel}
            className="flex gap-1 rounded-lg border p-0.5"
            style={{ borderColor: 'var(--aq-border2)' }}
          >
            {modeButton('write', d.content.write)}
            {modeButton('preview', d.content.preview)}
          </div>
        </div>
        {mode === 'write' ? (
          <textarea
            id="tc-content"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            className={`min-h-48 flex-1 resize-none font-mono ${FIELD_CLASS}`}
          />
        ) : (
          <div
            className="min-h-48 flex-1 overflow-x-auto rounded border px-3 py-2"
            style={{ borderColor: 'var(--aq-border2)' }}
            data-testid="topic-content-preview"
          >
            {content.trim() ? (
              <MarkdownViewer content={content} />
            ) : (
              <p className="text-sm" style={{ color: 'var(--aq-text3)' }}>{d.content.previewEmpty}</p>
            )}
          </div>
        )}
      </div>

      <div>
        <label htmlFor="tc-tags" className={LABEL_CLASS}>{d.detail.tagsLabel}</label>
        <TagCombobox id="tc-tags" value={tags} onChange={setTags} searchTags={searchTags} />
      </div>

      {error && (
        <p role="alert" className="text-sm" style={{ color: 'var(--aq-error)' }}>{error}</p>
      )}

      {/* Sticky inside the shell's scroll area, so the save control stays in view. */}
      <div
        className="sticky bottom-0 z-10 -mx-4 flex items-center justify-between gap-3 border-t px-4 py-3 sm:-mx-6 sm:px-6"
        style={{ borderColor: 'var(--aq-border)', background: 'var(--aq-bg)' }}
      >
        <span
          role="status"
          className="min-w-0 truncate text-sm font-medium"
          style={{ color: 'var(--aq-accent)' }}
        >
          {dirty ? d.content.unsaved : ''}
        </span>
        <Button type="submit" variant="primary" size="md" className="min-h-11" disabled={saving || !dirty} isLoading={saving}>
          {d.content.save}
        </Button>
      </div>

      {toast && <Toast toast={toast} />}
    </form>
  );
}
