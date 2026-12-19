'use client';

import { useMemo, useState } from 'react';
import { useAdminTopics } from '@web/context/admin-topic-context';
import { useDict } from '@web/context/dict-context';
import { adminTopicHref } from './AdminTopicTabs';
import { TopicPickerDialog } from './TopicPickerDialog';

/**
 * *Trocar de tópico* (RFC 0029 §4): the shell's way to another topic without
 * going back to the start screen. It opens the picker over the loaded list;
 * each result is a link to that topic's *Conteúdo*, so leaving goes through
 * the unsaved-changes guard like the path or the tab bar. The dialog closes
 * only once the link was actually followed.
 */
export function TopicSwitcher({ topicId, className = '' }: { topicId: string; className?: string }) {
  const dict = useDict();
  const s = dict.admin.topics.switcher;
  const { nodes } = useAdminTopics();
  const [open, setOpen] = useState(false);
  const exclude = useMemo(() => [topicId], [topicId]);

  return (
    <>
      <button
        type="button"
        aria-label={s.open}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className={`flex min-h-11 min-w-11 flex-shrink-0 items-center justify-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors duration-150 hover:bg-[var(--aq-bg3)] focus:outline-none focus:ring-2 focus:ring-[var(--aq-accent)] ${className}`}
        style={{ borderColor: 'var(--aq-border2)', color: 'var(--aq-text2)' }}
        data-testid="topic-switcher"
      >
        <svg aria-hidden="true" className="h-4 w-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7h12m0 0l-4-4m4 4l-4 4M16 17H4m0 0l4 4m-4-4l4-4" />
        </svg>
        <span className="hidden whitespace-nowrap sm:inline">{s.open}</span>
      </button>

      {open && (
        <TopicPickerDialog
          heading={s.heading}
          label={s.searchLabel}
          topics={nodes}
          exclude={exclude}
          hrefFor={(topic) => adminTopicHref(topic.id)}
          onPick={() => setOpen(false)}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
