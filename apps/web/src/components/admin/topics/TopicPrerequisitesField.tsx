'use client';

import { useState } from 'react';
import { useDict } from '@web/context/dict-context';

type TopicPrerequisitesFieldProps = {
  /** The id of the element that names the field. */
  labelledBy: string;
  describedBy?: string;
  /** The prerequisite topic ids, in order. */
  value: readonly string[];
  onChange: (ids: string[]) => void;
  className?: string;
};

function parseIds(text: string): string[] {
  return text.split(',').map((s) => s.trim()).filter(Boolean);
}

/**
 * The prerequisites control of *Ajustes*: today's comma-separated list of
 * topic ids. Its contract is `value` / `onChange` over an array of ids, so the
 * picker by title (M33 Task 06) replaces this component and nothing around it.
 * The typed text is local: it is seeded from `value` once, when the field mounts.
 */
export function TopicPrerequisitesField({ labelledBy, describedBy, value, onChange, className }: TopicPrerequisitesFieldProps) {
  const dict = useDict();
  const d = dict.admin.topics.detail;
  const [text, setText] = useState(() => value.join(', '));

  return (
    <input
      type="text"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(parseIds(e.target.value));
      }}
      placeholder={d.prereqIdsPlaceholder}
      className={className}
    />
  );
}
