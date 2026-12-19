'use client';

import React, { useState } from 'react';
import { Button } from '@web/components/design-system';
import { useDict } from '@web/context/dict-context';
import type { CreateTopicInput } from '@web/lib/admin-topics-api';

type CreateTopicModalProps = {
  parentId: string | null;
  onSubmit: (data: CreateTopicInput) => Promise<void>;
  onClose: () => void;
};

export function CreateTopicModal({ parentId, onSubmit, onClose }: CreateTopicModalProps) {
  const dict = useDict();
  const d = dict.admin.topics.form;

  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!title.trim()) { setError(d.titleRequired); return; }
    setSubmitting(true);
    try {
      await onSubmit({ title: title.trim(), parentId });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : d.errorGeneral);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={parentId ? d.addChildTitle : d.newRootTitle}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
    >
      <div className="w-full max-w-sm rounded-lg bg-white p-6 shadow-xl dark:bg-zinc-900">
        <h2 className="mb-4 text-lg font-semibold text-zinc-900 dark:text-zinc-50">
          {parentId ? d.addChildTitle : d.newRootTitle}
        </h2>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label htmlFor="cm-title" className="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">
              {d.titleLabel}
            </label>
            <input
              id="cm-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="min-h-11 w-full rounded border border-zinc-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-50"
              autoFocus
            />
          </div>

          {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}

          <div className="flex justify-end gap-3 pt-2">
            <Button
              type="button"
              onClick={onClose}
              variant="secondary"
              size="md"
              className="min-h-11"
            >
              {d.cancelButton}
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              variant="primary"
              size="md"
              className="min-h-11"
              isLoading={submitting}
            >
              {d.createButton}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
