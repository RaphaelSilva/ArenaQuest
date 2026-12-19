'use client';

import { useEffect, useState } from 'react';
import { Button } from '@web/components/design-system';
import { useDict } from '@web/context/dict-context';
import { SettingsSection } from './SettingsSection';

/** The topic id, readable and selectable, with a button that copies it and says so. */
export function TopicIdSection({ topicId }: { topicId: string }) {
  const dict = useDict();
  const d = dict.admin.topics.settings;
  const [feedback, setFeedback] = useState<'copied' | 'failed' | null>(null);

  // The confirmation clears itself; the timer dies with the component.
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(null), 2000);
    return () => clearTimeout(timer);
  }, [feedback]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(topicId);
      setFeedback('copied');
    } catch {
      setFeedback('failed');
    }
  }

  return (
    <SettingsSection headingId="ts-id-heading" heading={d.idHeading} description={d.idHelp}>
      <div className="flex flex-wrap items-center gap-3">
        <code
          className="min-w-0 select-all break-all rounded border px-3 py-2 font-mono text-xs"
          style={{ borderColor: 'var(--aq-border2)', color: 'var(--aq-text2)' }}
          data-testid="topic-id-value"
        >
          {topicId}
        </code>
        <Button type="button" variant="secondary" size="md" className="min-h-11" onClick={handleCopy}>
          {d.copyId}
        </Button>
        <span
          role="status"
          className="text-sm font-medium"
          style={{ color: feedback === 'failed' ? 'var(--aq-error)' : 'var(--aq-accent)' }}
        >
          {feedback === 'copied' ? d.idCopied : feedback === 'failed' ? d.idCopyFailed : ''}
        </span>
      </div>
    </SettingsSection>
  );
}
