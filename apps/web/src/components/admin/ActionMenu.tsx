'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';

/** One entry of an `ActionMenu`. */
export type ActionMenuItem = {
  key: string;
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  /** Painted with the error colour: an action that cannot be undone. */
  danger?: boolean;
};

type ActionMenuProps = {
  /** The button's accessible name; also the sheet's heading on a phone. */
  label: string;
  items: readonly ActionMenuItem[];
  className?: string;
};

/**
 * A button that opens a list of actions: a popover under the button from
 * 640 px, a bottom sheet below it. The two are one element laid out by the
 * `sm` breakpoint, so no script measures the viewport.
 *
 * Keyboard: Enter, Space or ArrowDown opens on the first action (ArrowUp on
 * the last); arrows move and wrap, Home and End jump; Escape, Tab, an outside
 * click and choosing an action all close it, and focus goes back to the
 * button. Every action is at least 44 px tall. It knows nothing about what
 * the actions do.
 */
export function ActionMenu({ label, items, className = '' }: ActionMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  /** Which action takes focus when the menu opens. */
  const focusOnOpen = useRef<'first' | 'last'>('first');
  const menuId = useId();

  function enabledItems(): HTMLButtonElement[] {
    return Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);
  }

  function close(returnFocus: boolean) {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  }

  function openMenu(focus: 'first' | 'last') {
    focusOnOpen.current = focus;
    setOpen(true);
  }

  useEffect(() => {
    if (!open) return;
    const targets = enabledItems();
    (focusOnOpen.current === 'last' ? targets[targets.length - 1] : targets[0])?.focus();

    function onPointerDown(event: MouseEvent) {
      if (rootRef.current && event.target instanceof Node && !rootRef.current.contains(event.target)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  function handleButtonKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      openMenu(event.key === 'ArrowUp' ? 'last' : 'first');
    }
  }

  function handleMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const targets = enabledItems();
    const index = targets.indexOf(document.activeElement as HTMLButtonElement);
    let next: number | null = null;
    switch (event.key) {
      case 'ArrowDown': next = index < 0 ? 0 : (index + 1) % targets.length; break;
      case 'ArrowUp': next = index < 0 ? targets.length - 1 : (index - 1 + targets.length) % targets.length; break;
      case 'Home': next = 0; break;
      case 'End': next = targets.length - 1; break;
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        close(true);
        return;
      case 'Tab':
        // The menu is one stop: Tab leaves it and the page's order carries on from the button.
        close(true);
        return;
      default:
        return;
    }
    event.preventDefault();
    targets[next]?.focus();
  }

  function handleSelect(item: ActionMenuItem) {
    close(true);
    item.onSelect();
  }

  return (
    <div ref={rootRef} className={`relative flex-shrink-0 ${className}`}>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? close(false) : openMenu('first'))}
        onKeyDown={handleButtonKeyDown}
        className="flex h-11 w-11 items-center justify-center rounded-lg border transition-colors duration-150 hover:border-[var(--aq-accent)] hover:text-[var(--aq-accent)]"
        style={{ borderColor: 'var(--aq-border2)', color: 'var(--aq-text2)' }}
      >
        <svg aria-hidden="true" viewBox="0 0 20 20" className="h-5 w-5" fill="currentColor">
          <circle cx="4" cy="10" r="1.6" />
          <circle cx="10" cy="10" r="1.6" />
          <circle cx="16" cy="10" r="1.6" />
        </svg>
      </button>

      {open && (
        <>
          {/* The sheet's backdrop; from 640 px the popover has none. */}
          <div
            aria-hidden="true"
            data-testid="action-menu-backdrop"
            className="fixed inset-0 z-40 bg-black/40 sm:hidden"
            onClick={() => close(false)}
          />
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label={label}
            onKeyDown={handleMenuKeyDown}
            className="fixed inset-x-0 bottom-0 z-50 max-h-[80dvh] overflow-y-auto rounded-t-2xl border-t p-2 pb-4 shadow-xl sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-full sm:mt-1 sm:max-h-none sm:w-max sm:min-w-52 sm:max-w-xs sm:rounded-lg sm:border sm:p-1"
            style={{ background: 'var(--aq-bg2)', borderColor: 'var(--aq-border2)' }}
          >
            <p
              aria-hidden="true"
              className="truncate px-3 pb-2 pt-1 text-xs font-semibold uppercase tracking-wide sm:hidden"
              style={{ color: 'var(--aq-text3)' }}
            >
              {label}
            </p>
            {items.map((item) => (
              <button
                key={item.key}
                type="button"
                role="menuitem"
                tabIndex={-1}
                disabled={item.disabled}
                onClick={() => handleSelect(item)}
                className="flex min-h-11 w-full items-center rounded-md px-3 text-left text-sm font-medium transition-colors duration-150 hover:bg-[var(--aq-bg3)] focus:bg-[var(--aq-bg3)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                style={{ color: item.danger ? 'var(--aq-error)' : 'var(--aq-text)' }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
