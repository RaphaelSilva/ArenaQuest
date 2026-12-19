'use client';

import { useDict } from '@web/context/dict-context';
import { useShowArchived } from './use-show-archived';

/**
 * *Mostrar arquivados*: the per-device choice that keeps or drops the archived
 * group of a topic list. The start screen and *Subtópicos* render the same
 * toggle over the same stored choice.
 */
export function ShowArchivedToggle() {
  const dict = useDict();
  const [showArchived, setShowArchived] = useShowArchived();

  return (
    <label
      className="flex min-h-11 cursor-pointer items-center gap-2 text-sm"
      style={{ color: 'var(--aq-text2)' }}
    >
      <input
        type="checkbox"
        checked={showArchived}
        onChange={(event) => setShowArchived(event.target.checked)}
        className="h-4 w-4"
        style={{ accentColor: 'var(--aq-accent)' }}
      />
      {dict.admin.topics.start.showArchived}
    </label>
  );
}
