'use client';

import { useEffect, useRef, useState } from 'react';

export type ToastKind = 'error' | 'success';
export type ToastState = { message: string; kind: ToastKind };
export type ShowToast = (message: string, kind: ToastKind) => void;

/**
 * The screen's one toast: the latest message, cleared four seconds after it
 * was shown. A newer message restarts the four seconds — the timer of the one
 * it replaced is cancelled, so it cannot take the newer message down early.
 */
export function useToast(): { toast: ToastState | null; showToast: ShowToast } {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The timer dies with the screen.
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  function showToast(message: string, kind: ToastKind) {
    if (timer.current) clearTimeout(timer.current);
    setToast({ message, kind });
    timer.current = setTimeout(() => setToast(null), 4000);
  }

  return { toast, showToast };
}

/**
 * The toast is a message, not a control: it takes no pointer events, so the
 * few seconds it sits over the bottom of the screen never swallow a tap meant
 * for what is under it — the last action of a phone action sheet, a save bar.
 */
export function Toast({ toast }: { toast: ToastState }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`pointer-events-none fixed bottom-4 right-4 z-50 rounded-lg px-4 py-3 text-sm font-medium shadow-lg ${
        toast.kind === 'error'
          ? 'bg-red-600 text-white'
          : 'bg-green-600 text-white'
      }`}
    >
      {toast.message}
    </div>
  );
}
