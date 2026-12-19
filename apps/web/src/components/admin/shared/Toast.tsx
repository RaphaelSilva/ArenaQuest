'use client';

import { useState } from 'react';

export type ToastKind = 'error' | 'success';
export type ToastState = { message: string; kind: ToastKind };
export type ShowToast = (message: string, kind: ToastKind) => void;

/** The screen's one toast: the latest message, cleared four seconds after it was shown. */
export function useToast(): { toast: ToastState | null; showToast: ShowToast } {
  const [toast, setToast] = useState<ToastState | null>(null);

  function showToast(message: string, kind: ToastKind) {
    setToast({ message, kind });
    setTimeout(() => setToast(null), 4000);
  }

  return { toast, showToast };
}

export function Toast({ toast }: { toast: ToastState }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-4 right-4 z-50 rounded-lg px-4 py-3 text-sm font-medium shadow-lg ${
        toast.kind === 'error'
          ? 'bg-red-600 text-white'
          : 'bg-green-600 text-white'
      }`}
    >
      {toast.message}
    </div>
  );
}
