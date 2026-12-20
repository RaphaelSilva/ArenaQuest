'use client';

import { useEffect, useRef } from 'react';
import { useDict } from '@web/context/dict-context';
import { eventFlyerUrl } from '@web/lib/events-api';

/**
 * The whole flyer, uncropped, in a viewport-safe lightbox. Mounted only while
 * open, so the server-rendered page carries no modal markup.
 */
export function EventFlyerModal({
  slug,
  title,
  onClose,
}: {
  slug: string;
  title: string;
  onClose: () => void;
}) {
  const dict = useDict();
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex h-dvh w-full flex-col overflow-hidden"
      style={{ background: 'rgba(0, 0, 0, 0.8)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={dict.events.board.flyerDialogLabel(title)}
        className="pointer-events-none flex h-full min-h-0 w-full flex-col"
      >
        <div
          className="pointer-events-auto flex flex-shrink-0 justify-end p-2"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-[8px] border px-4 text-[13px] font-bold"
            style={{
              borderColor: 'var(--aq-border2)',
              background: 'var(--aq-bg2)',
              color: 'var(--aq-text)',
            }}
          >
            {dict.events.board.flyerClose}
          </button>
        </div>
        <div
          data-flyer-backdrop
          className="pointer-events-auto flex min-h-0 flex-1 items-center justify-center p-2 pt-0"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={eventFlyerUrl(slug)}
            alt={dict.events.board.flyerAlt(title)}
            className="max-h-full max-w-full object-contain"
          />
        </div>
      </div>
    </div>
  );
}
