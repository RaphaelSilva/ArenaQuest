'use client';

import { useState } from 'react';
import { MarkdownViewer } from '@web/components/catalog/MarkdownViewer';

/** The text-field look of the backoffice forms; the Markdown textarea and its sibling inputs share it. */
export const FIELD_CLASS = 'w-full rounded border border-zinc-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-50';

type MarkdownFieldProps = {
  /** The textarea's id; the label points at it. */
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** The accessible name of the *Escrever* / *Visualizar* group. */
  modeLabel: string;
  writeLabel: string;
  previewLabel: string;
  /** Shown in *Visualizar* while there is nothing to render. */
  previewEmpty: string;
  previewTestId?: string;
};

/**
 * A Markdown field with *Escrever* / *Visualizar*: the textarea, or the text
 * rendered as the catalog renders it. It takes the height its column leaves,
 * with a floor so it never collapses. The mode is the field's own; the text
 * is the caller's.
 */
export function MarkdownField({
  id, label, value, onChange, modeLabel, writeLabel, previewLabel, previewEmpty, previewTestId,
}: MarkdownFieldProps) {
  const [mode, setMode] = useState<'write' | 'preview'>('write');

  const modeButton = (target: 'write' | 'preview', text: string) => (
    <button
      type="button"
      aria-pressed={mode === target}
      onClick={() => setMode(target)}
      className="flex min-h-11 items-center rounded-md px-3 text-sm font-medium transition-colors duration-150"
      style={{
        background: mode === target ? 'var(--aq-accent-glow)' : 'transparent',
        color: mode === target ? 'var(--aq-accent)' : 'var(--aq-text2)',
      }}
    >
      {text}
    </button>
  );

  return (
    <div className="flex min-h-64 flex-1 flex-col">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
          {label}
        </label>
        <div
          role="group"
          aria-label={modeLabel}
          className="flex gap-1 rounded-lg border p-0.5"
          style={{ borderColor: 'var(--aq-border2)' }}
        >
          {modeButton('write', writeLabel)}
          {modeButton('preview', previewLabel)}
        </div>
      </div>
      {mode === 'write' ? (
        <textarea
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={`min-h-48 flex-1 resize-none font-mono ${FIELD_CLASS}`}
        />
      ) : (
        <div
          className="min-h-48 flex-1 overflow-x-auto rounded border px-3 py-2"
          style={{ borderColor: 'var(--aq-border2)' }}
          data-testid={previewTestId}
        >
          {value.trim() ? (
            <MarkdownViewer content={value} />
          ) : (
            <p className="text-sm" style={{ color: 'var(--aq-text3)' }}>{previewEmpty}</p>
          )}
        </div>
      )}
    </div>
  );
}
