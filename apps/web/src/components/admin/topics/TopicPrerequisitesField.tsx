'use client';

import { useMemo, useRef, useState } from 'react';
import { Button } from '@web/components/design-system';
import { useAdminTopics } from '@web/context/admin-topic-context';
import { useDict } from '@web/context/dict-context';
import { TopicPickerDialog } from './TopicPickerDialog';
import { isArchivedTopic } from './use-archive-topic';

type TopicPrerequisitesFieldProps = {
  /** The id of the element that names the field. */
  labelledBy: string;
  describedBy?: string;
  /** The topic being edited: never offered as its own prerequisite. */
  topicId: string;
  /** The prerequisite topic ids, in order — exactly what the save sends. */
  value: readonly string[];
  onChange: (ids: string[]) => void;
};

/**
 * The prerequisites control of *Ajustes*: one chip per id, named by the
 * topic's title, with a remove control, and *Adicionar pré-requisito*, which
 * opens the picker by title. Its contract is still `value` / `onChange` over
 * an array of ids. An id that matches no loaded topic is shown as a chip
 * carrying the raw id and stays in `value` until the operator removes it —
 * nothing is dropped silently. The topic itself and the ids already chosen
 * are not offered.
 */
export function TopicPrerequisitesField({ labelledBy, describedBy, topicId, value, onChange }: TopicPrerequisitesFieldProps) {
  const dict = useDict();
  const d = dict.admin.topics;
  const p = d.prereqs;
  const { nodes } = useAdminTopics();
  const [picking, setPicking] = useState(false);
  const addRef = useRef<HTMLButtonElement | null>(null);

  const byId = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const exclude = useMemo(() => [topicId, ...value], [topicId, value]);

  function remove(id: string) {
    onChange(value.filter((other) => other !== id));
    // The chip's own button is gone: keep the keyboard inside the field.
    addRef.current?.focus();
  }

  return (
    <div>
      {value.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--aq-text2)' }} data-testid="topic-prereqs-empty">
          {p.empty}
        </p>
      ) : (
        <ul
          aria-labelledby={labelledBy}
          aria-describedby={describedBy}
          className="flex min-w-0 flex-wrap gap-2"
          data-testid="topic-prereqs"
        >
          {value.map((id) => {
            const topic = byId.get(id);
            const name = topic ? topic.title || d.untitledTopic : id;
            return (
              <li
                key={id}
                data-prerequisite-id={id}
                className="flex min-h-11 min-w-0 max-w-full items-center gap-1 rounded-lg border pl-3 text-sm"
                style={{ borderColor: 'var(--aq-border2)', background: 'var(--aq-bg2)', color: 'var(--aq-text)' }}
              >
                <span className="min-w-0 break-words py-1">
                  <span className={topic ? '' : 'break-all font-mono text-xs'}>{name}</span>
                  {!topic && (
                    <span className="ml-2 text-xs" style={{ color: 'var(--aq-text3)' }}>
                      ({p.unknown})
                    </span>
                  )}
                  {topic && isArchivedTopic(topic) && (
                    <span className="ml-2 text-xs" style={{ color: 'var(--aq-text3)' }}>
                      ({d.detail.statusArchived})
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  aria-label={p.remove(name)}
                  onClick={() => remove(id)}
                  className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg transition-colors duration-150 hover:bg-[var(--aq-bg3)] focus:outline-none focus:ring-2 focus:ring-[var(--aq-accent)]"
                  style={{ color: 'var(--aq-text2)' }}
                >
                  <svg aria-hidden="true" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <Button
        ref={addRef}
        type="button"
        variant="secondary"
        size="md"
        className="mt-3 min-h-11"
        aria-haspopup="dialog"
        onClick={() => setPicking(true)}
      >
        {p.add}
      </Button>

      {picking && (
        <TopicPickerDialog
          heading={p.pickerHeading}
          label={p.searchLabel}
          topics={nodes}
          exclude={exclude}
          onPick={(topic) => {
            if (!value.includes(topic.id)) onChange([...value, topic.id]);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  );
}
