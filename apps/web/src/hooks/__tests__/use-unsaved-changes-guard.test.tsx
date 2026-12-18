import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useUnsavedChangesGuard } from '../use-unsaved-changes-guard';

const MESSAGE = 'Discard?';

function Harness({ dirty }: { dirty: boolean }) {
  useUnsavedChangesGuard(dirty, MESSAGE);
  return (
    <div>
      <a href="/elsewhere"><span>in-app</span></a>
      <a href="/elsewhere" target="_blank" rel="noreferrer">new tab</a>
      <a href="https://example.com/away">external</a>
      <a href="#section">same page</a>
      <button type="button">not a link</button>
    </div>
  );
}

/** Whether a click got past the guard: a bubble-phase listener on `document` saw it. */
let reached: ReturnType<typeof vi.fn>;
const onBubble = (e: Event) => {
  reached();
  e.preventDefault(); // jsdom does not implement navigation
};

function beforeUnloadPrevented(): boolean {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe('useUnsavedChangesGuard', () => {
  const confirmSpy = vi.fn<(message?: string) => boolean>();
const originalConfirm = window.confirm;

  beforeEach(() => {
    reached = vi.fn();
    document.addEventListener('click', onBubble);
    confirmSpy.mockReset().mockReturnValue(false);
    window.confirm = confirmSpy;
  });

  afterEach(() => {
    document.removeEventListener('click', onBubble);
    window.confirm = originalConfirm;
  });

  it('never asks while clean', () => {
    render(<Harness dirty={false} />);
    fireEvent.click(screen.getByText('in-app'));
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(reached).toHaveBeenCalledTimes(1);
    expect(beforeUnloadPrevented()).toBe(false);
  });

  it('asks on an in-app link and cancels the click when declined', () => {
    render(<Harness dirty />);
    fireEvent.click(screen.getByText('in-app'));
    expect(confirmSpy).toHaveBeenCalledWith(MESSAGE);
    expect(reached).not.toHaveBeenCalled();
  });

  it('lets the click through when accepted', () => {
    confirmSpy.mockReturnValue(true);
    render(<Harness dirty />);
    fireEvent.click(screen.getByText('in-app'));
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(reached).toHaveBeenCalledTimes(1);
  });

  it('ignores new-tab, modified, external and same-page clicks, and non-links', () => {
    render(<Harness dirty />);
    fireEvent.click(screen.getByText('new tab'));
    fireEvent.click(screen.getByText('in-app'), { ctrlKey: true });
    fireEvent.click(screen.getByText('in-app'), { button: 1 });
    fireEvent.click(screen.getByText('external'));
    fireEvent.click(screen.getByText('same page'));
    fireEvent.click(screen.getByText('not a link'));
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(reached).toHaveBeenCalledTimes(6);
  });

  it('holds a reload or close while dirty and stops once clean or unmounted', () => {
    const { rerender, unmount } = render(<Harness dirty />);
    expect(beforeUnloadPrevented()).toBe(true);

    rerender(<Harness dirty={false} />);
    expect(beforeUnloadPrevented()).toBe(false);
    fireEvent.click(screen.getByText('in-app'));
    expect(confirmSpy).not.toHaveBeenCalled();

    rerender(<Harness dirty />);
    unmount();
    expect(beforeUnloadPrevented()).toBe(false);
  });
});
