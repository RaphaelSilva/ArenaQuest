import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dictEn } from '@web/i18n/dict-en';
import { AccountApiError } from '@web/lib/account-api';
import { renderWithDict } from './fixtures';

const changePassword = vi.fn<(current: string, next: string) => Promise<void>>();

vi.mock('@web/context/auth-context', () => ({
  useApiClient: () => ({ account: { changePassword } }),
}));

import { ChangePasswordDialog } from '../ChangePasswordDialog';

const copy = dictEn.settings.changePassword;
const onClose = vi.fn();
const onSuccess = vi.fn();

function renderDialog() {
  return renderWithDict(<ChangePasswordDialog onClose={onClose} onSuccess={onSuccess} />);
}

const current = () => screen.getByLabelText(copy.currentPasswordLabel);
const next = () => screen.getByLabelText(copy.newPasswordLabel);
const confirm = () => screen.getByLabelText(copy.confirmPasswordLabel);
const submit = () => screen.getByRole('button', { name: copy.submitButton });

async function fill(user: ReturnType<typeof userEvent.setup>, a: string, b: string, c: string) {
  if (a) await user.type(current(), a);
  if (b) await user.type(next(), b);
  if (c) await user.type(confirm(), c);
}

beforeEach(() => {
  vi.clearAllMocks();
  changePassword.mockResolvedValue(undefined);
});

describe('ChangePasswordDialog — the dialog', () => {
  it('is a modal dialog labelled by its title', () => {
    renderDialog();
    const dialog = screen.getByRole('dialog', { name: copy.title });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
  });

  it('moves focus to Current password on open', () => {
    renderDialog();
    expect(current()).toHaveFocus();
  });

  it('starts empty', () => {
    renderDialog();
    expect(current()).toHaveValue('');
    expect(next()).toHaveValue('');
    expect(confirm()).toHaveValue('');
  });

  it('closes on Esc', async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on Cancel and on the × button', async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.click(screen.getByRole('button', { name: dictEn.common.cancel }));
    await user.click(screen.getByRole('button', { name: dictEn.common.close }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('stays open on a backdrop click', async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.type(current(), 'typed');
    await user.click(screen.getByTestId('change-password-backdrop'));
    fireEvent.mouseDown(screen.getByTestId('change-password-backdrop'));

    expect(onClose).not.toHaveBeenCalled();
    expect(current()).toHaveValue('typed');
  });

  it('traps focus: Tab from the last control returns to the first, and Shift+Tab the other way', async () => {
    const user = userEvent.setup();
    renderDialog();
    const first = screen.getByRole('button', { name: dictEn.common.close });
    const last = submit();

    last.focus();
    await user.tab();
    expect(first).toHaveFocus();

    await user.tab({ shift: true });
    expect(last).toHaveFocus();
  });

  it('returns focus to the element that opened it, and releases the page scroll, when it closes', () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();

    const view = renderDialog();
    expect(current()).toHaveFocus();
    expect(document.body.style.overflow).toBe('hidden');

    view.unmount();
    expect(opener).toHaveFocus();
    expect(document.body.style.overflow).toBe('');
    opener.remove();
  });
});

describe('ChangePasswordDialog — the form it lifted from the settings page', () => {
  it('changes the password and reports success', async () => {
    const user = userEvent.setup();
    renderDialog();
    await fill(user, 'Old12345', 'NewPass123', 'NewPass123');
    await user.click(submit());

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(changePassword).toHaveBeenCalledWith('Old12345', 'NewPass123');
  });

  it('requires every field', async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.click(submit());

    expect(screen.getAllByText(copy.errorRequired)).toHaveLength(3);
    expect(changePassword).not.toHaveBeenCalled();
  });

  it.each([
    ['a short password', 'Ab1', 'Ab1', copy.errorMinLength],
    ['a password with no digit', 'abcdefghij', 'abcdefghij', copy.errorNoDigit],
    ['a confirmation that differs', 'NewPass123', 'NewPass124', copy.errorMismatch],
  ])('refuses %s before any request', async (_label, newPw, confirmPw, message) => {
    const user = userEvent.setup();
    renderDialog();
    await fill(user, 'Old12345', newPw, confirmPw);
    await user.click(submit());

    // The short-password rule shares its copy with the field's placeholder.
    expect(screen.getAllByText(message).length).toBeGreaterThan(0);
    expect(changePassword).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('puts a wrong current password under its field and stays open', async () => {
    const user = userEvent.setup();
    changePassword.mockRejectedValue(new AccountApiError('InvalidCurrentPassword', 400, 'wrong'));
    renderDialog();
    await fill(user, 'Wrong123', 'NewPass123', 'NewPass123');
    await user.click(submit());

    await waitFor(() => expect(current()).toHaveAccessibleDescription(copy.errorCurrentInvalid));
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows the general error on any other failure', async () => {
    const user = userEvent.setup();
    changePassword.mockRejectedValue(new AccountApiError('NetworkError', 0, 'down'));
    renderDialog();
    await fill(user, 'Old12345', 'NewPass123', 'NewPass123');
    await user.click(submit());

    expect(await screen.findByRole('alert')).toHaveTextContent(copy.errorGeneral);
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('shows the loading label and disables the button while the request is in flight', async () => {
    const user = userEvent.setup();
    let release!: () => void;
    changePassword.mockImplementation(() => new Promise<void>((resolve) => { release = resolve; }));
    renderDialog();
    await fill(user, 'Old12345', 'NewPass123', 'NewPass123');
    await user.click(submit());

    expect(screen.getByRole('button', { name: copy.loadingButton })).toBeDisabled();
    release();
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
  });

  it('shows and hides the three passwords with one toggle', async () => {
    const user = userEvent.setup();
    renderDialog();
    expect(current()).toHaveAttribute('type', 'password');

    await user.click(screen.getByRole('button', { name: copy.showPassword }));
    expect(current()).toHaveAttribute('type', 'text');
    expect(next()).toHaveAttribute('type', 'text');
    expect(confirm()).toHaveAttribute('type', 'text');

    await user.click(screen.getByRole('button', { name: copy.hidePassword }));
    expect(current()).toHaveAttribute('type', 'password');
  });
});
