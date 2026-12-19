'use client';

import { useEffect, useState } from 'react';
import { Button } from '@web/components/design-system';
import { SettingsSection } from './SettingsSection';

type IdCopySectionProps = {
  /** The id shown and copied. */
  value: string;
  headingId: string;
  heading: string;
  description: string;
  copyLabel: string;
  copiedLabel: string;
  copyFailedLabel: string;
  valueTestId?: string;
};

/** An item's id, readable and selectable, with a button that copies it and says so. */
export function IdCopySection({
  value, headingId, heading, description, copyLabel, copiedLabel, copyFailedLabel, valueTestId,
}: IdCopySectionProps) {
  const [feedback, setFeedback] = useState<'copied' | 'failed' | null>(null);

  // The confirmation clears itself; the timer dies with the component.
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(null), 2000);
    return () => clearTimeout(timer);
  }, [feedback]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback('copied');
    } catch {
      setFeedback('failed');
    }
  }

  return (
    <SettingsSection headingId={headingId} heading={heading} description={description}>
      <div className="flex flex-wrap items-center gap-3">
        <code
          className="min-w-0 select-all break-all rounded border px-3 py-2 font-mono text-xs"
          style={{ borderColor: 'var(--aq-border2)', color: 'var(--aq-text2)' }}
          data-testid={valueTestId}
        >
          {value}
        </code>
        <Button type="button" variant="secondary" size="md" className="min-h-11" onClick={handleCopy}>
          {copyLabel}
        </Button>
        <span
          role="status"
          className="text-sm font-medium"
          style={{ color: feedback === 'failed' ? 'var(--aq-error)' : 'var(--aq-accent)' }}
        >
          {feedback === 'copied' ? copiedLabel : feedback === 'failed' ? copyFailedLabel : ''}
        </span>
      </div>
    </SettingsSection>
  );
}
