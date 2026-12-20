import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PROFILE_BIO_MAX, PROFILE_NAME_MIN } from '@arenaquest/shared/domain/profile/limits';
import { DictProvider } from '@web/context/dict-context';
import { dictEn } from '@web/i18n/dict-en';
import { ProfileApiError, type Profile, type UpdateProfileInput } from '@web/lib/profile-api';
import { marina, renderWithDict } from './fixtures';

const updateProfile = vi.fn<(input: UpdateProfileInput) => Promise<Profile>>();
const removeAvatar = vi.fn<() => Promise<Profile>>();
const requestEmailChange = vi.fn<() => Promise<void>>();
const getProfile = vi.fn<() => Promise<Profile>>();

vi.mock('@web/context/auth-context', () => ({
  useApiClient: () => ({ profile: { updateProfile, removeAvatar, requestEmailChange, getProfile } }),
}));

import { ProfileForm } from '../ProfileForm';

const copy = dictEn.profile;
const PHOTO = 'https://storage.example.com/avatars/u1/a.jpg?sig=1';
const onSaved = vi.fn();

function renderForm(profile: Profile = marina) {
  return renderWithDict(<ProfileForm profile={profile} onSaved={onSaved} />);
}

const nameInput = () => screen.getByLabelText(copy.personal.nameLabel);
const phoneInput = () => screen.getByLabelText(copy.personal.phoneLabel);
const whatsapp = () => screen.getByRole('checkbox', { name: copy.personal.whatsapp });
const telegram = () => screen.getByRole('checkbox', { name: copy.personal.telegram });
const saveButton = () => screen.getByRole('button', { name: dictEn.common.saveChanges });
const bioSource = () => screen.getByRole('textbox', { name: copy.about.sourceLabel });
/** The save's own live region — the e-mail field has another, for its cancel. */
const savedMessage = () => {
  const outside = screen.getAllByRole('status').filter((el) => !screen.getByTestId('email-change-field').contains(el));
  expect(outside).toHaveLength(1);
  return outside[0];
};

/** The API's answer to a save: the stored profile with the sent fields applied. */
function answerWith(base: Profile = marina) {
  updateProfile.mockImplementation(async (input) => ({ ...base, ...input }) as Profile);
}

beforeEach(() => {
  vi.clearAllMocks();
  answerWith();
});

describe('ProfileForm — the loaded profile', () => {
  it('shows the saved name, phone, marks and e-mail', () => {
    renderForm();
    expect(nameInput()).toHaveValue('Marina Tavares');
    expect(phoneInput()).toHaveValue('+55 (11) 98765-4321');
    // The formatted value is the saved number: nothing to save yet.
    expect(saveButton()).toBeDisabled();
    expect(whatsapp()).toBeChecked();
    expect(telegram()).not.toBeChecked();
    expect(screen.getByLabelText(copy.personal.emailLabel)).toHaveValue('marina@example.com');
  });

  it('keeps the e-mail read-only, with its helper line and its own change action', () => {
    renderForm();
    const email = screen.getByLabelText(copy.personal.emailLabel);
    expect(email).toHaveAttribute('readonly');
    expect(email).toHaveAccessibleDescription(copy.personal.emailHelper);
    // A plain button: it never submits the form.
    expect(screen.getByRole('button', { name: copy.email.change })).toHaveAttribute('type', 'button');
  });

  it('says who reads what, under Personal details and above About me', () => {
    renderForm();
    expect(screen.getByText(copy.personal.audience)).toBeInTheDocument();
    expect(screen.getByText(copy.about.audience)).toBeInTheDocument();
  });

  it('shows the initials of the first and last word of the name while there is no photo', () => {
    renderForm({ ...marina, name: 'Marina de Souza Tavares' });
    expect(screen.getByTestId('profile-photo')).toHaveTextContent('MT');
    // Change photo is offered; Remove only exists with a photo.
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([
      copy.photo.change,
      copy.email.change,
      copy.about.edit,
      dictEn.common.saveChanges,
    ]);
    expect(screen.getByText(copy.photo.helper)).toBeInTheDocument();
  });

  it('shows the photo, with Remove beside Change photo, when the profile has one', () => {
    renderForm({ ...marina, avatarUrl: PHOTO });
    expect(screen.getByTestId('profile-photo').querySelector('img')).toHaveAttribute('src', PHOTO);
    expect(screen.getByRole('button', { name: copy.photo.remove })).toBeInTheDocument();
  });

  it('falls back to the initials when the photo address fails', () => {
    renderForm({ ...marina, avatarUrl: PHOTO });
    fireEvent.error(screen.getByTestId('profile-photo').querySelector('img')!);
    expect(screen.getByTestId('profile-photo')).toHaveTextContent('MT');
    expect(screen.getByTestId('profile-photo').querySelector('img')).toBeNull();
  });

  it('removes the photo outside the save, keeping what is being typed', async () => {
    const user = userEvent.setup();
    const withPhoto = { ...marina, avatarUrl: PHOTO };
    removeAvatar.mockResolvedValue(marina);
    const { rerender } = renderForm(withPhoto);

    await user.clear(nameInput());
    await user.type(nameInput(), 'Marina Souza');
    await user.click(screen.getByRole('button', { name: copy.photo.remove }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(marina));
    expect(updateProfile).not.toHaveBeenCalled();

    // The page hands the new saved profile back, as `ProfileContext` does.
    rerender(
      <DictProvider value={dictEn}>
        <ProfileForm profile={marina} onSaved={onSaved} />
      </DictProvider>,
    );
    expect(screen.getByTestId('profile-photo')).toHaveTextContent('MT');
    expect(screen.queryByRole('button', { name: copy.photo.remove })).not.toBeInTheDocument();
    expect(nameInput()).toHaveValue('Marina Souza');
    expect(saveButton()).toBeEnabled();
  });

  it('titles its sections with h2, leaving the h1 to the page', () => {
    renderForm();
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      copy.personal.title,
      copy.about.title,
    ]);
  });
});

describe('ProfileForm — saving', () => {
  it('disables the save button until something differs from the loaded profile', async () => {
    const user = userEvent.setup();
    renderForm();
    expect(saveButton()).toBeDisabled();

    await user.type(nameInput(), 'x');
    expect(saveButton()).toBeEnabled();

    // Back to the saved value: nothing to save again.
    await user.type(nameInput(), '{Backspace}');
    expect(saveButton()).toBeDisabled();
  });

  it('does not count a reformatted phone or surrounding spaces as a change', async () => {
    const user = userEvent.setup();
    // No marks: emptying the field on the way would untick them, which is a change.
    renderForm({ ...marina, phoneWhatsapp: false });
    await user.clear(phoneInput());
    await user.type(phoneInput(), '+55 (11) 98765-4321');
    await user.type(nameInput(), '  ');
    expect(saveButton()).toBeDisabled();
  });

  it('sends only the changed field', async () => {
    const user = userEvent.setup();
    renderForm();
    await user.clear(nameInput());
    await user.type(nameInput(), '  Marina T.  ');
    await user.click(saveButton());

    await waitFor(() => expect(updateProfile).toHaveBeenCalledTimes(1));
    expect(updateProfile).toHaveBeenCalledWith({ name: 'Marina T.' });
  });

  it('sends the phone as digits, with the marks that changed', async () => {
    const user = userEvent.setup();
    renderForm();
    await user.clear(phoneInput());
    await user.type(phoneInput(), '+55 (21) 91234-5678');
    // Emptying the field unticked WhatsApp; it is left that way, and Telegram is ticked.
    await user.click(telegram());
    await user.click(saveButton());

    await waitFor(() => expect(updateProfile).toHaveBeenCalledTimes(1));
    expect(updateProfile).toHaveBeenCalledWith({ phone: '5521912345678', phoneWhatsapp: false, phoneTelegram: true });
  });

  it('sends every changed field in one request', async () => {
    const user = userEvent.setup();
    renderForm();
    await user.type(nameInput(), ' Jr');
    await user.click(telegram());
    await user.click(screen.getByRole('button', { name: copy.about.edit }));
    await user.clear(bioSource());
    await user.type(bioSource(), 'New text');
    await user.click(saveButton());

    await waitFor(() => expect(updateProfile).toHaveBeenCalledTimes(1));
    expect(updateProfile).toHaveBeenCalledWith({ name: 'Marina Tavares Jr', phoneTelegram: true, bio: 'New text' });
  });

  it('shows the saved message, hands the profile over, and clears the message on the next edit', async () => {
    const user = userEvent.setup();
    renderForm();
    expect(savedMessage()).toBeEmptyDOMElement();

    await user.type(nameInput(), ' Jr');
    await user.click(saveButton());

    await waitFor(() => expect(savedMessage()).toHaveTextContent(copy.save.saved));
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ name: 'Marina Tavares Jr' }));

    await user.type(nameInput(), '!');
    expect(savedMessage()).toBeEmptyDOMElement();
  });

  it('disables the save button while a save is in flight, and sends once', async () => {
    const user = userEvent.setup();
    let release!: (profile: Profile) => void;
    updateProfile.mockImplementation(() => new Promise<Profile>((resolve) => { release = resolve; }));
    renderForm();

    await user.type(nameInput(), ' Jr');
    await user.click(saveButton());

    const busy = screen.getByRole('button', { name: copy.save.saving });
    expect(busy).toBeDisabled();
    await user.click(busy);
    expect(updateProfile).toHaveBeenCalledTimes(1);

    release({ ...marina, name: 'Marina Tavares Jr' });
    await waitFor(() => expect(savedMessage()).toHaveTextContent(copy.save.saved));
  });

  it('keeps the header on the saved name while a new one is being typed', async () => {
    const user = userEvent.setup();
    renderForm();
    await user.type(nameInput(), ' Jr');
    expect(screen.getByTestId('profile-saved-name')).toHaveTextContent(/^Marina Tavares$/);
  });

  it('reports a failed save and keeps what was typed', async () => {
    const user = userEvent.setup();
    updateProfile.mockRejectedValue(new ProfileApiError('NetworkError', 0, 'down'));
    renderForm();
    await user.type(nameInput(), ' Jr');
    await user.click(saveButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(copy.save.error);
    expect(nameInput()).toHaveValue('Marina Tavares Jr');
    expect(saveButton()).toBeEnabled();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('puts an API refusal under the field it names', async () => {
    const user = userEvent.setup();
    updateProfile.mockRejectedValue(
      new ProfileApiError('BadRequest', 400, 'refused', { field: 'phone', detail: 'InvalidPhone' }),
    );
    renderForm();
    await user.type(phoneInput(), '9');
    await user.click(saveButton());

    await waitFor(() => expect(phoneInput()).toHaveAccessibleDescription(copy.errors.phoneInvalid));
    expect(phoneInput()).toBeInvalid();
    expect(nameInput()).toBeValid();
  });
});

describe('ProfileForm — field rules', () => {
  it('refuses a phone the API would refuse, under the field, before any request', async () => {
    const user = userEvent.setup();
    renderForm();
    await user.clear(phoneInput());
    await user.type(phoneInput(), '12345');
    await user.click(saveButton());

    expect(phoneInput()).toHaveAccessibleDescription(copy.errors.phoneInvalid);
    expect(updateProfile).not.toHaveBeenCalled();

    // Editing the field clears its error.
    await user.type(phoneInput(), '6');
    expect(phoneInput()).toBeValid();
  });

  it('refuses a name shorter than the shared minimum before any request', async () => {
    const user = userEvent.setup();
    renderForm();
    await user.clear(nameInput());
    await user.type(nameInput(), 'M');
    await user.click(saveButton());

    expect(nameInput()).toHaveAccessibleDescription(copy.errors.nameTooShort(PROFILE_NAME_MIN));
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it('unticks and disables both marks when the phone is emptied, and sends only the cleared phone', async () => {
    const user = userEvent.setup();
    renderForm({ ...marina, phoneTelegram: true });
    expect(whatsapp()).toBeChecked();
    expect(telegram()).toBeChecked();

    await user.clear(phoneInput());
    expect(whatsapp()).not.toBeChecked();
    expect(telegram()).not.toBeChecked();
    expect(whatsapp()).toBeDisabled();
    expect(telegram()).toBeDisabled();

    await user.click(saveButton());
    await waitFor(() => expect(updateProfile).toHaveBeenCalledTimes(1));
    expect(updateProfile).toHaveBeenCalledWith({ phone: null });
  });

  it('opens with the marks disabled when there is no phone, and enables them once one is typed', async () => {
    const user = userEvent.setup();
    renderForm({ ...marina, phone: null, phoneWhatsapp: false, phoneTelegram: false });
    expect(whatsapp()).toBeDisabled();
    expect(telegram()).toBeDisabled();

    await user.type(phoneInput(), '11987654321');
    expect(whatsapp()).toBeEnabled();
    expect(telegram()).toBeEnabled();
  });

  it('groups the two marks under their legend', () => {
    renderForm();
    const group = screen.getByRole('group', { name: copy.personal.marksLegend });
    expect(within(group).getAllByRole('checkbox')).toHaveLength(2);
  });
});

describe('ProfileForm — About me', () => {
  it('opens rendered, with bold as bold and an Edit text button', () => {
    renderForm();
    const preview = screen.getByTestId('profile-bio-preview');
    expect(preview.querySelector('strong')).toHaveTextContent('2nd dan');
    expect(preview).not.toHaveTextContent('**');
    expect(screen.getByRole('button', { name: copy.about.edit })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: copy.about.sourceLabel })).not.toBeInTheDocument();
  });

  it('shows the Markdown source and the counter on Edit text, and moves focus to it', async () => {
    const user = userEvent.setup();
    renderForm();
    await user.click(screen.getByRole('button', { name: copy.about.edit }));

    expect(bioSource()).toHaveValue(marina.bio);
    expect(bioSource()).toHaveFocus();
    expect(screen.getByText(copy.about.counter(marina.bio.length, PROFILE_BIO_MAX))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: copy.about.preview })).toBeInTheDocument();
  });

  it('keeps an unsaved edit across Preview and back, without saving anything', async () => {
    const user = userEvent.setup();
    renderForm();
    await user.click(screen.getByRole('button', { name: copy.about.edit }));
    await user.clear(bioSource());
    await user.type(bioSource(), 'Now _teaching_ kids.');
    await user.click(screen.getByRole('button', { name: copy.about.preview }));

    const preview = screen.getByTestId('profile-bio-preview');
    expect(preview.querySelector('em')).toHaveTextContent('teaching');
    expect(updateProfile).not.toHaveBeenCalled();
    // Still unsaved: the button stays available from the rendered state.
    expect(saveButton()).toBeEnabled();

    await user.click(screen.getByRole('button', { name: copy.about.edit }));
    expect(bioSource()).toHaveValue('Now _teaching_ kids.');
  });

  it('saves from the rendered state', async () => {
    const user = userEvent.setup();
    renderForm();
    await user.click(screen.getByRole('button', { name: copy.about.edit }));
    await user.type(bioSource(), ' More.');
    await user.click(screen.getByRole('button', { name: copy.about.preview }));
    await user.click(saveButton());

    await waitFor(() => expect(updateProfile).toHaveBeenCalledWith({ bio: `${marina.bio} More.` }));
  });

  it('previews a Markdown heading as bold text, never as a second page title', () => {
    renderForm({ ...marina, bio: '# Sensei\n\nTeaches on Tuesdays.' });
    const preview = screen.getByTestId('profile-bio-preview');
    expect(preview.querySelector('h1, h2, h3, h4, h5, h6')).toBeNull();
    expect(preview.querySelector('p > strong')).toHaveTextContent('Sensei');
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
  });

  it('opens a previewed link in a new tab, as the read-only view does', () => {
    renderForm({ ...marina, bio: 'See [my dojo](https://example.com/dojo).' });
    const link = within(screen.getByTestId('profile-bio-preview')).getByRole('link', { name: 'my dojo' });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow');
  });

  it('opens an empty text in the textarea, with nothing to preview', () => {
    renderForm({ ...marina, bio: '' });
    expect(bioSource()).toHaveValue('');
    expect(screen.getByText(copy.about.counter(0, PROFILE_BIO_MAX))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: copy.about.preview })).toBeDisabled();
    expect(screen.queryByTestId('profile-bio-preview')).not.toBeInTheDocument();
  });

  it('counts what the API will store, not what was typed', async () => {
    const user = userEvent.setup();
    renderForm({ ...marina, bio: '' });
    await user.type(bioSource(), '<b>hi</b>');
    // `sanitizeProfileBio` drops the tags: two characters are stored.
    expect(screen.getByText(copy.about.counter(2, PROFILE_BIO_MAX))).toBeInTheDocument();
  });

  it('refuses a text over the limit under the textarea, before any request', async () => {
    const user = userEvent.setup();
    renderForm({ ...marina, bio: '' });
    await user.click(bioSource());
    await user.paste('a'.repeat(PROFILE_BIO_MAX + 1));
    await user.click(saveButton());

    expect(bioSource()).toHaveAccessibleDescription(new RegExp(copy.errors.bioTooLong(PROFILE_BIO_MAX)));
    expect(updateProfile).not.toHaveBeenCalled();
  });
});

describe('ProfileForm — the e-mail is not part of the save', () => {
  it('requests the change on its own, keeping what is being typed and the header address', async () => {
    const user = userEvent.setup();
    requestEmailChange.mockResolvedValue(undefined);
    getProfile.mockResolvedValue({ ...marina, pendingEmail: 'new@example.org' });
    renderForm();

    await user.clear(nameInput());
    await user.type(nameInput(), 'Marina T');
    await user.click(screen.getByRole('button', { name: copy.email.change }));
    await user.type(screen.getByLabelText(copy.email.newLabel), 'new@example.org');
    await user.type(screen.getByLabelText(copy.email.passwordLabel), 'Student1234!{Enter}');

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ pendingEmail: 'new@example.org' })));
    expect(requestEmailChange).toHaveBeenCalledTimes(1);
    expect(updateProfile).not.toHaveBeenCalled();
    expect(nameInput()).toHaveValue('Marina T');
    expect(saveButton()).toBeEnabled();
    // The header still shows the address in force.
    expect(screen.getAllByText(marina.email).length).toBeGreaterThan(0);
  });
});
