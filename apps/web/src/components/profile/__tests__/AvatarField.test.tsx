import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dictEn } from '@web/i18n/dict-en';
import { ProfileApiError, type Profile } from '@web/lib/profile-api';
import { marina, renderWithDict } from './fixtures';

const calls: string[] = [];
const presignAvatar = vi.fn();
const uploadAvatar = vi.fn();
const finalizeAvatar = vi.fn();
const removeAvatar = vi.fn();

vi.mock('@web/context/auth-context', () => ({
  useApiClient: () => ({ profile: { presignAvatar, uploadAvatar, finalizeAvatar, removeAvatar } }),
}));

import { AvatarField } from '../AvatarField';

const copy = dictEn.profile.photo;
const OLD_PHOTO = 'https://storage.example.com/avatars/u1/old.jpg?sig=1';
const NEW_PHOTO = 'https://storage.example.com/avatars/u1/new.jpg?sig=2';
const UPLOAD_URL = 'https://storage.example.com/avatars/u1/new.jpg?X-Amz-Signature=abc';

const withPhoto: Profile = { ...marina, avatarUrl: OLD_PHOTO };
const afterUpload: Profile = { ...marina, avatarUrl: NEW_PHOTO };

/** What the canvas would hand back: a small square JPEG. */
const square = new Blob([new Uint8Array(1234)], { type: 'image/jpeg' });
const prepare = vi.fn<(file: Blob) => Promise<Blob>>();
const onChanged = vi.fn();

function renderField(profile: Profile = marina) {
  return renderWithDict(<AvatarField profile={profile} onChanged={onChanged} prepare={prepare} />);
}

const picker = () => screen.getByLabelText(copy.inputLabel) as HTMLInputElement;
const changeButton = () => screen.getByRole('button', { name: copy.change });
const removeButton = () => screen.queryByRole('button', { name: copy.remove });
const progress = () => screen.getByTestId('profile-photo-progress');

/** `applyAccept: false`: a file the picker's filter did not stop still reaches the component. */
async function pick(file: File) {
  await userEvent.setup({ applyAccept: false }).upload(picker(), file);
}

const phonePhoto = () => new File([new Uint8Array(4 * 1024 * 1024)], 'IMG_0042.PNG', { type: 'image/png' });

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  prepare.mockImplementation(async () => {
    calls.push('prepare');
    return square;
  });
  presignAvatar.mockImplementation(async () => {
    calls.push('presign');
    return { uploadUrl: UPLOAD_URL, expiresAt: '2026-01-01T00:00:00.000Z' };
  });
  uploadAvatar.mockImplementation(async () => {
    calls.push('put');
  });
  finalizeAvatar.mockImplementation(async () => {
    calls.push('finalize');
    return afterUpload;
  });
  removeAvatar.mockResolvedValue({ ...marina, avatarUrl: null });
});

describe('AvatarField — uploading', () => {
  it('prepares the square JPEG first, then presign → PUT → finalize, and hands over the new profile', async () => {
    renderField();
    const file = phonePhoto();
    await pick(file);

    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(afterUpload));
    expect(calls).toEqual(['prepare', 'presign', 'put', 'finalize']);
    expect(prepare).toHaveBeenCalledWith(file);
    // What is declared is the prepared JPEG, never the 4 MB PNG that was picked.
    expect(presignAvatar).toHaveBeenCalledWith({ fileName: 'avatar.jpg', contentType: 'image/jpeg', sizeBytes: square.size });
    expect(uploadAvatar).toHaveBeenCalledWith(UPLOAD_URL, square);
    expect(progress()).toHaveTextContent(copy.done.updated);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('offers only JPEG, PNG and WebP in the picker', () => {
    renderField();
    expect(picker()).toHaveAttribute('accept', 'image/jpeg,image/png,image/webp');
  });

  it('shows each step and disables both buttons while it runs', async () => {
    let release!: () => void;
    uploadAvatar.mockImplementation(() => new Promise<void>((resolve) => { release = resolve; }));
    renderField(withPhoto);
    await pick(phonePhoto());

    await waitFor(() => expect(progress()).toHaveTextContent(copy.progress.uploading));
    expect(changeButton()).toBeDisabled();
    expect(removeButton()).toBeDisabled();
    expect(onChanged).not.toHaveBeenCalled();

    release();
    await waitFor(() => expect(progress()).toHaveTextContent(copy.done.updated));
    expect(changeButton()).toBeEnabled();
  });

  it('refuses a type outside JPEG, PNG and WebP with a message and no request', async () => {
    renderField();
    await pick(new File(['x'], 'photo.heic', { type: 'image/heic' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(copy.errors.type);
    expect(prepare).not.toHaveBeenCalled();
    expect(presignAvatar).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('refuses a file the browser cannot decode with a message and no request', async () => {
    prepare.mockRejectedValue(new Error('not an image'));
    renderField();
    // A text file renamed .jpg: the type says JPEG, the bytes do not.
    await pick(new File(['hello'], 'notes.jpg', { type: 'image/jpeg' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(copy.errors.decode);
    expect(presignAvatar).not.toHaveBeenCalled();
    expect(uploadAvatar).not.toHaveBeenCalled();
    expect(finalizeAvatar).not.toHaveBeenCalled();
    expect(changeButton()).toBeEnabled();
  });

  it('keeps the previous photo when finalize fails, and says so', async () => {
    finalizeAvatar.mockRejectedValue(new ProfileApiError('Unknown', 422, 'UPLOAD_MISMATCH'));
    renderField(withPhoto);
    await pick(phonePhoto());

    expect(await screen.findByRole('alert')).toHaveTextContent(copy.errors.upload);
    // The profile — and with it the photo on screen — was never replaced.
    expect(onChanged).not.toHaveBeenCalled();
    expect(removeButton()).toBeInTheDocument();
    expect(changeButton()).toBeEnabled();
  });

  it('stops at a failed PUT: finalize is never asked', async () => {
    uploadAvatar.mockRejectedValue(new ProfileApiError('UploadFailed', 0, 'Upload failed.'));
    renderField();
    await pick(phonePhoto());

    expect(await screen.findByRole('alert')).toHaveTextContent(copy.errors.upload);
    expect(finalizeAvatar).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('has its own message for too many attempts', async () => {
    presignAvatar.mockRejectedValue(new ProfileApiError('TooManyRequests', 429, 'Too many attempts.'));
    renderField();
    await pick(phonePhoto());

    expect(await screen.findByRole('alert')).toHaveTextContent(copy.errors.rateLimited);
    expect(uploadAvatar).not.toHaveBeenCalled();
  });

  it('clears an earlier error when the next attempt succeeds', async () => {
    finalizeAvatar.mockRejectedValueOnce(new ProfileApiError('Unknown', 502, 'down'));
    renderField();
    await pick(phonePhoto());
    expect(await screen.findByRole('alert')).toBeInTheDocument();

    await pick(phonePhoto());
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(afterUpload));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('AvatarField — Remove', () => {
  it('is absent when there is no photo', () => {
    renderField();
    expect(changeButton()).toBeInTheDocument();
    expect(removeButton()).not.toBeInTheDocument();
  });

  it('removes the photo at once and hands over the profile without one', async () => {
    renderField(withPhoto);
    await userEvent.click(removeButton()!);

    await waitFor(() => expect(onChanged).toHaveBeenCalledWith({ ...marina, avatarUrl: null }));
    expect(removeAvatar).toHaveBeenCalledTimes(1);
    expect(progress()).toHaveTextContent(copy.done.removed);
  });

  it('says so when the removal fails, and keeps the photo', async () => {
    removeAvatar.mockRejectedValue(new ProfileApiError('NetworkError', 0, 'Network failure.'));
    renderField(withPhoto);
    await userEvent.click(removeButton()!);

    expect(await screen.findByRole('alert')).toHaveTextContent(copy.errors.remove);
    expect(onChanged).not.toHaveBeenCalled();
    expect(removeButton()).toBeInTheDocument();
  });
});

describe('AvatarField — inside a form', () => {
  it('never submits the form it sits in', async () => {
    const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
    renderWithDict(
      <form onSubmit={onSubmit}>
        <AvatarField profile={withPhoto} onChanged={onChanged} prepare={prepare} />
      </form>,
    );
    await userEvent.click(changeButton());
    await userEvent.click(removeButton()!);
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
