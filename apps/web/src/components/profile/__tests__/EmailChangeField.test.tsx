import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dictEn } from '@web/i18n/dict-en';
import { ProfileApiError, type Profile, type RequestEmailChangeInput } from '@web/lib/profile-api';
import { marina, renderWithDict } from './fixtures';

const requestEmailChange = vi.fn<(input: RequestEmailChangeInput) => Promise<void>>();
const cancelEmailChange = vi.fn<() => Promise<void>>();
const getProfile = vi.fn<() => Promise<Profile>>();

vi.mock('@web/context/auth-context', () => ({
  useApiClient: () => ({ profile: { requestEmailChange, cancelEmailChange, getProfile } }),
}));

import { EmailChangeField } from '../EmailChangeField';

const copy = dictEn.profile;
const e = copy.email;
const NEW = 'marina.t@example.org';

/** The field with the profile kept the way `ProfileContext` keeps it. */
function Harness({ initial, onChanged }: { initial: Profile; onChanged: (p: Profile) => void }) {
  const [profile, setProfile] = useState(initial);
  return (
    <EmailChangeField
      profile={profile}
      onChanged={(next) => {
        onChanged(next);
        setProfile(next);
      }}
    />
  );
}

const onChanged = vi.fn();
function renderField(profile: Profile = marina) {
  return renderWithDict(<Harness initial={profile} onChanged={onChanged} />);
}

const current = () => screen.getByLabelText(copy.personal.emailLabel);
const newInput = () => screen.getByLabelText(e.newLabel);
const passwordInput = () => screen.getByLabelText(e.passwordLabel);
const changeButton = () => screen.getByRole('button', { name: e.change });
const sendButton = () => screen.getByRole('button', { name: e.submit });

async function fillAndSend(address = NEW, password = 'Student1234!') {
  await userEvent.click(changeButton());
  await userEvent.type(newInput(), address);
  await userEvent.type(passwordInput(), password);
  await userEvent.click(sendButton());
}

beforeEach(() => {
  vi.clearAllMocks();
  requestEmailChange.mockResolvedValue(undefined);
  cancelEmailChange.mockResolvedValue(undefined);
  getProfile.mockResolvedValue({ ...marina, pendingEmail: NEW });
});

describe('EmailChangeField — normal', () => {
  it('shows the current address read-only, with its helper and a change action', () => {
    renderField();
    expect(current()).toHaveValue(marina.email);
    expect(current()).toHaveAttribute('readonly');
    expect(current()).toHaveAccessibleDescription(copy.personal.emailHelper);
    expect(changeButton()).toBeInTheDocument();
    expect(screen.queryByLabelText(e.passwordLabel)).not.toBeInTheDocument();
  });

  it('opens the new-address and current-password inputs, focused on the address', async () => {
    renderField();
    await userEvent.click(changeButton());
    expect(newInput()).toHaveFocus();
    expect(passwordInput()).toHaveAttribute('type', 'password');
    expect(passwordInput()).toHaveAttribute('autocomplete', 'current-password');
  });

  it('closes on Cancel, dropping what was typed', async () => {
    renderField();
    await userEvent.click(changeButton());
    await userEvent.type(newInput(), NEW);
    await userEvent.type(passwordInput(), 'secret');
    await userEvent.click(screen.getByRole('button', { name: e.cancelEdit }));
    expect(changeButton()).toHaveFocus();
    await userEvent.click(changeButton());
    expect(newInput()).toHaveValue('');
    expect(passwordInput()).toHaveValue('');
  });
});

describe('EmailChangeField — request', () => {
  it('sends the new address, trimmed and lower-cased, with the current password', async () => {
    renderField();
    await fillAndSend('  Marina.T@Example.org ', 'Student1234!');
    expect(requestEmailChange).toHaveBeenCalledWith({ newEmail: NEW, currentPassword: 'Student1234!' });
  });

  it('on 202 shows that a link went to the new address and the current one still applies', async () => {
    renderField();
    await fillAndSend();
    const notice = await screen.findByText(e.pending(NEW, marina.email));
    expect(notice).toHaveAttribute('role', 'status');
    // The address in force is still the old one.
    expect(current()).toHaveValue(marina.email);
    expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ email: marina.email, pendingEmail: NEW }));
    expect(screen.getByRole('button', { name: e.cancelPending })).toHaveFocus();
    expect(screen.queryByLabelText(e.passwordLabel)).not.toBeInTheDocument();
  });

  it('applies the accepted address when the profile cannot be read back', async () => {
    getProfile.mockRejectedValue(new ProfileApiError('NetworkError', 0, 'Offline.'));
    renderField();
    await fillAndSend();
    expect(await screen.findByText(e.pending(NEW, marina.email))).toBeInTheDocument();
  });

  it('sends on Enter without submitting a surrounding form', async () => {
    const onSubmit = vi.fn((ev: React.FormEvent) => ev.preventDefault());
    renderWithDict(
      <form onSubmit={onSubmit}>
        <Harness initial={marina} onChanged={onChanged} />
      </form>,
    );
    await userEvent.click(changeButton());
    await userEvent.type(newInput(), NEW);
    await userEvent.type(passwordInput(), 'Student1234!{Enter}');
    await waitFor(() => expect(requestEmailChange).toHaveBeenCalledTimes(1));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('shows the field error on a wrong password, without the pending state, and drops the password', async () => {
    requestEmailChange.mockRejectedValue(new ProfileApiError('InvalidCurrentPassword', 400, 'Wrong.', { field: 'currentPassword' }));
    renderField();
    await fillAndSend();
    expect(await screen.findByText(e.errors.wrongPassword)).toBeInTheDocument();
    expect(passwordInput()).toHaveAttribute('aria-invalid', 'true');
    expect(passwordInput()).toHaveValue('');
    // The typed address stays, so only the password needs retyping.
    expect(newInput()).toHaveValue(NEW);
    expect(screen.queryByText(e.pending(NEW, marina.email))).not.toBeInTheDocument();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('drops the password after a successful request too', async () => {
    renderField();
    await fillAndSend();
    await screen.findByText(e.pending(NEW, marina.email));
    await userEvent.click(screen.getByRole('button', { name: e.cancelPending }));
    await userEvent.click(await screen.findByRole('button', { name: e.change }));
    expect(passwordInput()).toHaveValue('');
  });

  it('refuses an invalid address and an empty password before calling the API', async () => {
    renderField();
    await userEvent.click(changeButton());
    await userEvent.type(newInput(), 'not-an-address');
    await userEvent.click(sendButton());
    expect(screen.getByText(e.errors.invalid)).toBeInTheDocument();
    expect(screen.getByText(e.errors.passwordRequired)).toBeInTheDocument();
    expect(requestEmailChange).not.toHaveBeenCalled();
  });

  it('refuses the current address as the new one', async () => {
    renderField();
    await fillAndSend('MARINA@example.com');
    expect(screen.getByText(e.errors.same)).toBeInTheDocument();
    expect(requestEmailChange).not.toHaveBeenCalled();
  });

  it('places the API refusals of the address under the address', async () => {
    requestEmailChange.mockRejectedValueOnce(new ProfileApiError('BadRequest', 400, 'No.', { field: 'newEmail', detail: 'Invalid' }));
    renderField();
    await fillAndSend();
    expect(await screen.findByText(e.errors.invalid)).toBeInTheDocument();
    expect(newInput()).toHaveAttribute('aria-invalid', 'true');
  });

  it('says to wait when rate limited', async () => {
    requestEmailChange.mockRejectedValue(new ProfileApiError('TooManyRequests', 429, 'Slow.', { retryAfterSeconds: 3000 }));
    renderField();
    await fillAndSend();
    expect(await screen.findByRole('alert')).toHaveTextContent(e.errors.rateLimited);
  });

  it('shows a generic error on any other failure', async () => {
    requestEmailChange.mockRejectedValue(new ProfileApiError('Unknown', 500, 'Boom.'));
    renderField();
    await fillAndSend();
    expect(await screen.findByRole('alert')).toHaveTextContent(e.errors.request);
  });

  it('turns read-only when the API says the account has no password', async () => {
    requestEmailChange.mockRejectedValue(new ProfileApiError('EmailChangeUnavailable', 409, 'No password.'));
    renderField();
    await fillAndSend();
    expect(await screen.findByText(e.errors.unavailable)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('EmailChangeField — pending', () => {
  const pending: Profile = { ...marina, pendingEmail: NEW };

  it('shows the pending address with Cancel, and no change action', () => {
    renderField(pending);
    expect(screen.getByText(e.pending(NEW, marina.email))).toBeInTheDocument();
    expect(current()).toHaveValue(marina.email);
    expect(screen.queryByRole('button', { name: e.change })).not.toBeInTheDocument();
  });

  it('cancelling deletes the request and returns the field to its normal state', async () => {
    renderField(pending);
    await userEvent.click(screen.getByRole('button', { name: e.cancelPending }));
    expect(cancelEmailChange).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('button', { name: e.change })).toHaveFocus();
    expect(screen.getByText(e.cancelled)).toBeInTheDocument();
    expect(screen.queryByText(e.pending(NEW, marina.email))).not.toBeInTheDocument();
    expect(onChanged).toHaveBeenCalledWith({ ...pending, pendingEmail: null });
  });

  it('keeps the pending state when the cancel fails', async () => {
    cancelEmailChange.mockRejectedValue(new ProfileApiError('Unknown', 500, 'Boom.'));
    renderField(pending);
    fireEvent.click(screen.getByRole('button', { name: e.cancelPending }));
    expect(await screen.findByRole('alert')).toHaveTextContent(e.errors.cancel);
    expect(screen.getByText(e.pending(NEW, marina.email))).toBeInTheDocument();
  });
});

describe('EmailChangeField — Google-only account', () => {
  it('is read-only with the Google explanation and no action', () => {
    renderField({ ...marina, hasPassword: false });
    expect(current()).toHaveAttribute('readonly');
    expect(current()).toHaveAccessibleDescription(e.googleOnly);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
