import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect } from 'vitest';
import { dictPt } from '@web/i18n';
import { eventFlyerUrl } from '@web/lib/events-api';
import { EventFlyer } from '../EventFlyer';

const board = dictPt.events.board;
const T = 'Seminário de verão';
const S = 'seminario-de-verao';

function detail(hasFlyer = true) {
  return render(<EventFlyer slug={S} title={T} hasFlyer={hasFlyer} variant="detail" />);
}

describe('EventFlyer detail lightbox', () => {
  it('renders a trigger button with the cropped image and an expand badge, no dialog', () => {
    const { container } = detail();
    expect(screen.getByRole('button', { name: board.flyerExpand(T) })).toBeInTheDocument();
    expect(container.querySelector('[data-flyer-expand-badge]')).not.toBeNull();
    expect(screen.getByAltText(board.flyerAlt(T))).toHaveClass('object-cover');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens an uncropped dialog and focuses Close', async () => {
    const user = userEvent.setup();
    detail();
    await user.click(screen.getByRole('button', { name: board.flyerExpand(T) }));

    const dialog = screen.getByRole('dialog', { name: board.flyerDialogLabel(T) });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const img = dialog.querySelector('img')!;
    expect(img).toHaveClass('object-contain');
    expect(img).toHaveAttribute('src', eventFlyerUrl(S));
    expect(screen.getByRole('button', { name: board.flyerClose })).toHaveFocus();
    expect(document.body.style.overflow).toBe('hidden');
  });

  it('closes via Close, restoring focus and scroll', async () => {
    const user = userEvent.setup();
    detail();
    const trigger = screen.getByRole('button', { name: board.flyerExpand(T) });
    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: board.flyerClose }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(document.body.style.overflow).toBe('');
  });

  it('closes via Escape', async () => {
    const user = userEvent.setup();
    detail();
    const trigger = screen.getByRole('button', { name: board.flyerExpand(T) });
    await user.click(trigger);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('closes via the backdrop but not by clicking the image', async () => {
    const user = userEvent.setup();
    const { baseElement } = detail();
    await user.click(screen.getByRole('button', { name: board.flyerExpand(T) }));
    await user.click(screen.getByRole('dialog').querySelector('img')!);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(baseElement.querySelector('[data-flyer-backdrop]')!);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens with the keyboard', async () => {
    const user = userEvent.setup();
    detail();
    await user.tab();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('has no button when there is no flyer', () => {
    detail(false);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: board.flyerPlaceholderAlt(T) })).toBeInTheDocument();
  });

  it('drops the button when the image fails to load', () => {
    detail();
    fireEvent.error(screen.getByAltText(board.flyerAlt(T)));
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: board.flyerPlaceholderAlt(T) })).toBeInTheDocument();
  });

  it('card variant is not interactive', () => {
    render(<EventFlyer slug={S} title={T} hasFlyer variant="card" />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByAltText(board.flyerAlt(T))).toBeInTheDocument();
  });
});
