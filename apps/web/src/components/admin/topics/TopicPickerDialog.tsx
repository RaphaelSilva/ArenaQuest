'use client';

import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from '@web/components/design-system';
import { useDict } from '@web/context/dict-context';
import { TopicPicker, type TopicPickerProps } from './TopicPicker';

type TopicPickerDialogProps = Omit<TopicPickerProps, 'inputRef' | 'listClassName'> & {
  heading: string;
  /** One line under the heading. */
  description?: string;
  /** Shown between the heading and the search field — what is already chosen, for instance. */
  children?: ReactNode;
  onClose: () => void;
};

/** Results keep `tabindex="-1"`: the keyboard reaches them from the search field. */
const FOCUSABLE = 'button:not([disabled]):not([tabindex="-1"]), input:not([disabled]), a[href]:not([tabindex="-1"])';

/**
 * `TopicPicker` in a dialog — *Trocar de tópico* and the prerequisites'
 * *Adicionar*. Focus starts in the search field and stays inside, Escape, the
 * backdrop and *Fechar* close it, focus returns to the opener, and under
 * 640 px it fills the screen. Choosing does not close it: the caller decides.
 */
export function TopicPickerDialog({ heading, description, children, onClose, ...picker }: TopicPickerDialogProps) {
  const dict = useDict();
  const p = dict.admin.topics.picker;
  const headingId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    inputRef.current?.focus();
    return () => {
      if (previous && previous.isConnected) previous.focus();
    };
  }, []);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab' || !dialogRef.current) return;
    const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !dialogRef.current.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !dialogRef.current.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex bg-black/40 sm:items-center sm:justify-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        onKeyDown={onKeyDown}
        className="flex h-dvh w-full min-w-0 flex-col p-4 shadow-xl sm:h-auto sm:max-h-[90dvh] sm:max-w-lg sm:rounded-lg sm:border sm:p-6"
        style={{ background: 'var(--aq-bg2)', borderColor: 'var(--aq-border2)' }}
        data-testid="topic-picker-dialog"
      >
        <h2 id={headingId} className="text-lg font-semibold" style={{ color: 'var(--aq-text)' }}>
          {heading}
        </h2>
        {description && (
          <p className="mt-1 break-words text-sm" style={{ color: 'var(--aq-text2)' }}>
            {description}
          </p>
        )}

        <div className="mt-4 flex min-h-0 flex-1 flex-col">
          {children}
          <TopicPicker
            {...picker}
            inputRef={inputRef}
            // With content above it the list gives way, so the panel never outgrows its own height.
            listClassName={children ? 'flex-1 sm:max-h-[50dvh] sm:flex-initial' : 'flex-1 sm:max-h-[50dvh] sm:flex-none'}
          />
        </div>

        <div className="mt-4 flex flex-shrink-0 justify-end">
          <Button type="button" variant="secondary" size="md" className="min-h-11" onClick={onClose}>
            {p.close}
          </Button>
        </div>
      </div>
    </div>
  );
}
