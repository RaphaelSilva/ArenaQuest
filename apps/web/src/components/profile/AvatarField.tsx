'use client';

import { useRef, useState, type ChangeEvent, type CSSProperties } from 'react';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import { ProfileApiError, type AvatarContentType, type Profile } from '@web/lib/profile-api';

const FONT_TITLE = 'var(--font-space-grotesk), Space Grotesk, sans-serif';

/** What the picker offers and what is accepted from it (RFC 0031 §6). */
const ACCEPTED_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp'];
/** What is always uploaded, whatever was picked. */
const UPLOAD_TYPE: AvatarContentType = 'image/jpeg';
const UPLOAD_NAME = 'avatar.jpg';
/** The side of the uploaded square, at most. */
export const AVATAR_MAX_SIDE = 512;
const JPEG_QUALITY = 0.9;

type Decoded = { source: CanvasImageSource; width: number; height: number; release: () => void };

/** Decodes with the photo's own orientation applied, so a phone portrait is not uploaded sideways. */
async function decode(file: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, release: () => URL.revokeObjectURL(url) };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

/**
 * The picked image as the square JPEG that is uploaded: centre-cropped, scaled
 * down to at most 512 px (never up), re-encoded on the browser's canvas.
 * Rejects when the browser cannot decode the file.
 */
export async function squareJpeg(file: Blob): Promise<Blob> {
  const decoded = await decode(file);
  try {
    const crop = Math.min(decoded.width, decoded.height);
    if (!crop) throw new Error('Empty image.');
    const side = Math.min(AVATAR_MAX_SIDE, crop);

    const canvas = document.createElement('canvas');
    canvas.width = side;
    canvas.height = side;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No canvas.');
    // JPEG has no transparency: a transparent PNG gets a white ground, not a black one.
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, side, side);
    context.imageSmoothingQuality = 'high';
    context.drawImage(decoded.source, (decoded.width - crop) / 2, (decoded.height - crop) / 2, crop, crop, 0, 0, side, side);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, UPLOAD_TYPE, JPEG_QUALITY));
    if (!blob || blob.type !== UPLOAD_TYPE) throw new Error('Not encoded.');
    return blob;
  } finally {
    decoded.release();
  }
}

type Step = 'preparing' | 'uploading' | 'finishing' | 'removing';
type Failure = 'type' | 'decode' | 'rateLimited' | 'upload' | 'remove';
type Outcome = 'updated' | 'removed';

const s = {
  button: { flex: '1 1 0', minHeight: 44, padding: '10px 12px', borderRadius: 10, border: '1px solid var(--aq-border2)', background: 'transparent', fontFamily: FONT_TITLE, fontSize: 14, fontWeight: 700, color: 'var(--aq-text)', whiteSpace: 'nowrap' },
  line: { fontSize: 12, lineHeight: 1.5, margin: '8px 0 0' },
} satisfies Record<string, CSSProperties>;

type AvatarFieldProps = {
  /** The saved profile: *Remove* exists only while it has a photo. */
  profile: Profile;
  /** Called with the profile the API returned after an upload or a removal. */
  onChanged: (profile: Profile) => void;
  /** Turns the picked file into the square JPEG. Replaced in tests: jsdom has no canvas. */
  prepare?: (file: Blob) => Promise<Blob>;
};

/**
 * The photo actions of the profile form (RFC 0031 §6): *Change photo* and
 * *Remove*. Both act at once, outside the form's save.
 *
 * A picked file is checked and turned into the square JPEG **before** anything
 * is asked from the API; then `presign → PUT → finalize`. The profile — and so
 * the photo on screen — changes only with the answer of `finalize`, so a
 * failure at any step leaves the previous photo where it was.
 */
export function AvatarField({ profile, onChanged, prepare = squareJpeg }: AvatarFieldProps) {
  const dict = useDict();
  const copy = dict.profile.photo;
  const client = useApiClient();
  const inputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<Step | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const busy = step !== null;
  const hasPhoto = profile.avatarUrl !== null;

  function begin(first: Step) {
    setFailure(null);
    setOutcome(null);
    setStep(first);
  }

  async function handlePick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // The same file can be picked again after a failure.
    event.target.value = '';
    if (!file || busy) return;

    if (!ACCEPTED_TYPES.includes(file.type)) {
      setOutcome(null);
      setFailure('type');
      return;
    }

    begin('preparing');
    let blob: Blob;
    try {
      blob = await prepare(file);
    } catch {
      setStep(null);
      setFailure('decode');
      return;
    }

    try {
      setStep('uploading');
      const { uploadUrl } = await client.profile.presignAvatar({
        fileName: UPLOAD_NAME,
        contentType: UPLOAD_TYPE,
        sizeBytes: blob.size,
      });
      await client.profile.uploadAvatar(uploadUrl, blob);
      setStep('finishing');
      onChanged(await client.profile.finalizeAvatar());
      setOutcome('updated');
    } catch (err) {
      setFailure(err instanceof ProfileApiError && err.code === 'TooManyRequests' ? 'rateLimited' : 'upload');
    } finally {
      setStep(null);
    }
  }

  async function handleRemove() {
    if (busy) return;
    begin('removing');
    try {
      onChanged(await client.profile.removeAvatar());
      setOutcome('removed');
    } catch {
      setFailure('remove');
    } finally {
      setStep(null);
    }
  }

  const buttonStyle: CSSProperties = { ...s.button, cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.55 : 1 };
  const progress = step ? copy.progress[step] : outcome ? copy.done[outcome] : '';

  return (
    // A fixed column beside the name, so a message wraps inside it instead of
    // pushing the row around; a full row, shared by the two buttons, once the
    // card is narrow (RFC 0031 §2). The basis is a class: an inline one would win.
    <div className="shrink grow-0 basis-[236px] max-[560px]:basis-full" style={{ minWidth: 0 }}>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPTED_TYPES.join(',')}
        onChange={handlePick}
        aria-label={copy.inputLabel}
        tabIndex={-1}
        hidden
      />
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" disabled={busy} onClick={() => inputRef.current?.click()} style={buttonStyle}>
          {copy.change}
        </button>
        {hasPhoto && (
          <button type="button" disabled={busy} onClick={() => void handleRemove()} style={buttonStyle}>
            {copy.remove}
          </button>
        )}
      </div>
      <p style={{ ...s.line, color: 'var(--aq-text2)' }}>{copy.helper}</p>
      {/* Always mounted, so a screen reader announces each step as it appears. */}
      <p aria-live="polite" data-testid="profile-photo-progress" style={{ ...s.line, margin: '4px 0 0', fontWeight: 600, color: step ? 'var(--aq-text2)' : 'var(--aq-accent3)' }}>
        {progress}
      </p>
      {failure && (
        <p role="alert" style={{ ...s.line, margin: '4px 0 0', color: 'var(--aq-error)' }}>{copy.errors[failure]}</p>
      )}
    </div>
  );
}
