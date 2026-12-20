import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dictEn } from '@web/i18n/dict-en';
import { renderWithDict } from './fixtures';

const changePassword = vi.fn<(current: string, next: string) => Promise<void>>();

vi.mock('@web/context/auth-context', () => ({
  useApiClient: () => ({ account: { changePassword } }),
}));

import { AccountCards } from '../AccountCards';

const copy = dictEn.profile.password;
const form = dictEn.settings.changePassword;
const billing = dictEn.settings.billingLink;

const openButton = () => screen.getByRole('button', { name: copy.open });

beforeEach(() => {
  vi.clearAllMocks();
  changePassword.mockResolvedValue(undefined);
});

describe('AccountCards — Billing', () => {
  it('is one whole-card link to the billing address, with the existing subtitle', () => {
    renderWithDict(<AccountCards hasPassword />);
    const link = screen.getByRole('link');
    expect(link).toHaveAttribute('href', '/settings/billing');
    expect(link).toHaveTextContent(billing.title);
    expect(link).toHaveTextContent(billing.subtitle);
  });

  it('comes before the Password card', () => {
    renderWithDict(<AccountCards hasPassword />);
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      billing.title,
      copy.title,
    ]);
  });
});

describe('AccountCards — Password', () => {
  it('states the consequence and opens the dialog', async () => {
    const user = userEvent.setup();
    renderWithDict(<AccountCards hasPassword />);
    expect(screen.getByText(copy.description)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(openButton());
    expect(screen.getByRole('dialog', { name: form.title })).toBeInTheDocument();
    expect(screen.getByLabelText(form.currentPasswordLabel)).toHaveFocus();
  });

  it('closes on Esc and returns focus to Change password', async () => {
    const user = userEvent.setup();
    renderWithDict(<AccountCards hasPassword />);
    await user.click(openButton());
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(openButton()).toHaveFocus();
  });

  it('opens by keyboard alone', async () => {
    const user = userEvent.setup();
    renderWithDict(<AccountCards hasPassword />);
    openButton().focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('stays open on a backdrop click', async () => {
    const user = userEvent.setup();
    renderWithDict(<AccountCards hasPassword />);
    await user.click(openButton());
    await user.click(screen.getByTestId('change-password-backdrop'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('discards what was typed: reopening starts empty', async () => {
    const user = userEvent.setup();
    renderWithDict(<AccountCards hasPassword />);
    await user.click(openButton());
    await user.type(screen.getByLabelText(form.currentPasswordLabel), 'typed');
    await user.click(screen.getByRole('button', { name: dictEn.common.cancel }));

    await user.click(openButton());
    expect(screen.getByLabelText(form.currentPasswordLabel)).toHaveValue('');
  });

  it('closes on a successful change, shows the existing toast and returns focus', async () => {
    const user = userEvent.setup();
    renderWithDict(<AccountCards hasPassword />);
    await user.click(openButton());
    await user.type(screen.getByLabelText(form.currentPasswordLabel), 'Old12345');
    await user.type(screen.getByLabelText(form.newPasswordLabel), 'NewPass123');
    await user.type(screen.getByLabelText(form.confirmPasswordLabel), 'NewPass123');
    await user.click(screen.getByRole('button', { name: form.submitButton }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(changePassword).toHaveBeenCalledWith('Old12345', 'NewPass123');
    expect(screen.getByRole('status')).toHaveTextContent(form.successToast);
    expect(openButton()).toHaveFocus();

    await user.click(screen.getByRole('button', { name: form.closeToast }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('explains a Google-only account and offers no dialog', () => {
    renderWithDict(<AccountCards hasPassword={false} />);
    expect(screen.getByText(copy.googleOnly)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByText(copy.description)).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
