/**
 * `ActionMenu` — the one menu of the admin screens: it opens, moves and closes
 * by keyboard alone, closes on Escape and an outside click, returns focus to
 * its button and keeps every action 44 px tall.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ActionMenu, type ActionMenuItem } from '../ActionMenu';

function setup(overrides: Partial<Record<'rename' | 'move' | 'archive', Partial<ActionMenuItem>>> = {}) {
  const onSelect = { rename: vi.fn(), move: vi.fn(), archive: vi.fn() };
  const items: ActionMenuItem[] = [
    { key: 'rename', label: 'Renomear', onSelect: onSelect.rename, ...overrides.rename },
    { key: 'move', label: 'Mover', onSelect: onSelect.move, ...overrides.move },
    { key: 'archive', label: 'Arquivar', danger: true, onSelect: onSelect.archive, ...overrides.archive },
  ];
  render(
    <div>
      <ActionMenu label="Ações" items={items} />
      <button type="button">fora</button>
    </div>,
  );
  return { onSelect, user: userEvent.setup(), trigger: screen.getByRole('button', { name: 'Ações' }) };
}

const item = (name: string) => screen.getByRole('menuitem', { name });

describe('ActionMenu', () => {
  it('is closed until its button is used, and says so', () => {
    const { trigger } = setup();

    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('opens on click with the first action focused and lists the actions in order', async () => {
    const { user, trigger } = setup();

    await user.click(trigger);

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menu', { name: 'Ações' })).toBeInTheDocument();
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual(['Renomear', 'Mover', 'Arquivar']);
    expect(item('Renomear')).toHaveFocus();
  });

  it('opens, moves, chooses and closes by keyboard alone, returning focus to the button', async () => {
    const { user, trigger, onSelect } = setup();

    await user.tab();
    expect(trigger).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(item('Renomear')).toHaveFocus();

    await user.keyboard('{ArrowDown}');
    expect(item('Mover')).toHaveFocus();
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(item('Renomear')).toHaveFocus(); // wraps
    await user.keyboard('{ArrowUp}');
    expect(item('Arquivar')).toHaveFocus(); // wraps back
    await user.keyboard('{Home}');
    expect(item('Renomear')).toHaveFocus();
    await user.keyboard('{End}');
    expect(item('Arquivar')).toHaveFocus();

    await user.keyboard('{ArrowUp}{Enter}');
    expect(onSelect.move).toHaveBeenCalledTimes(1);
    expect(onSelect.rename).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('opens on the last action with ArrowUp and on the first with ArrowDown', async () => {
    const { user, trigger } = setup();

    trigger.focus();
    await user.keyboard('{ArrowUp}');
    expect(item('Arquivar')).toHaveFocus();
    await user.keyboard('{Escape}');
    await user.keyboard('{ArrowDown}');
    expect(item('Renomear')).toHaveFocus();
  });

  it('closes on Escape without choosing and returns focus to the button', async () => {
    const { user, trigger, onSelect } = setup();

    await user.click(trigger);
    await user.keyboard('{ArrowDown}{Escape}');

    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(Object.values(onSelect).every((fn) => fn.mock.calls.length === 0)).toBe(true);
  });

  it('closes on Tab, back on its button', async () => {
    const { user, trigger } = setup();

    await user.click(trigger);
    await user.keyboard('{Tab}');

    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).not.toHaveAttribute('aria-expanded', 'true');
  });

  it('closes on an outside click, on the sheet backdrop and on a second click of the button', async () => {
    const { user, trigger } = setup();

    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: 'fora' }));
    expect(screen.queryByRole('menu')).toBeNull();

    await user.click(trigger);
    await user.click(screen.getByTestId('action-menu-backdrop'));
    expect(screen.queryByRole('menu')).toBeNull();

    await user.click(trigger);
    await user.click(trigger);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('chooses on click, once, and closes', async () => {
    const { user, trigger, onSelect } = setup();

    await user.click(trigger);
    await user.click(item('Arquivar'));

    expect(onSelect.archive).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('skips a disabled action with the arrows and does not run it', async () => {
    const { user, trigger, onSelect } = setup({ move: { disabled: true } });

    await user.click(trigger);
    await user.keyboard('{ArrowDown}');
    expect(item('Arquivar')).toHaveFocus();

    await user.click(item('Mover'));
    expect(onSelect.move).not.toHaveBeenCalled();
  });

  it('keeps the button and every action at least 44 px tall, as a sheet below 640 px', async () => {
    const { user, trigger } = setup();

    await user.click(trigger);

    expect(trigger.className).toContain('h-11');
    for (const el of screen.getAllByRole('menuitem')) expect(el.className).toContain('min-h-11');
    // One element, laid out by the breakpoint: a sheet pinned to the bottom, a popover from `sm`.
    const menu = screen.getByRole('menu');
    expect(menu.className).toContain('fixed inset-x-0 bottom-0');
    expect(menu.className).toContain('sm:absolute');
    expect(screen.getByTestId('action-menu-backdrop').className).toContain('sm:hidden');
  });
});
