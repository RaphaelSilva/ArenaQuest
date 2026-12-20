import type { HttpTransport } from './api-client';
import type { components } from './api-types.gen';

/** The caller's own profile, as `GET /v1/me/profile` returns it (RFC 0031 §5). */
export type Profile = components['schemas']['Profile'];

/** The fields `PATCH /v1/me/profile` accepts; only the ones present are written. */
export type UpdateProfileInput = {
  name?: string;
  /** `null` clears the number, and both marks with it. */
  phone?: string | null;
  phoneWhatsapp?: boolean;
  phoneTelegram?: boolean;
  bio?: string;
};

/**
 * Another person's profile, as `GET /v1/users/{id}/profile` returns it
 * (RFC 0031 §10). `contact` is `null` unless the API decided the caller may
 * read it — the web never asks for it separately and never hides it.
 */
export type UserProfileView = components['schemas']['UserProfileView'];

export type ProfileField = keyof UpdateProfileInput;

/** The fixed codes a `400 BadRequest` carries in `detail`. */
export type ProfileRefusal =
  | 'TooShort'
  | 'TooLong'
  | 'InvalidPhone'
  | 'PhoneRequired'
  | 'UnknownField'
  | 'EmptyBody'
  | 'Invalid';

export type ProfileApiErrorCode =
  | 'BadRequest'
  | 'Unauthorized'
  | 'NotFound'
  | 'TooManyRequests'
  /** The presigned PUT to the storage did not succeed. */
  | 'UploadFailed'
  | 'NetworkError'
  | 'Unknown';

/** The types a profile photo may be declared as (`POST …/avatar/presign`). */
export type AvatarContentType = 'image/jpeg' | 'image/png' | 'image/webp';

/** The strict body of `POST …/avatar/presign`: all three are required. */
export type PresignAvatarInput = { fileName: string; contentType: AvatarContentType; sizeBytes: number };

/** Where to PUT the photo, and until when that address is valid. */
export type AvatarUpload = components['schemas']['AvatarUpload'];

export class ProfileApiError extends Error {
  readonly code: ProfileApiErrorCode;
  readonly status: number;
  /** The offending field of a refusal, when the API names one. */
  readonly field?: ProfileField;
  readonly detail?: ProfileRefusal;

  constructor(
    code: ProfileApiErrorCode,
    status: number,
    message: string,
    refusal?: { field?: ProfileField; detail?: ProfileRefusal },
  ) {
    super(message);
    this.code = code;
    this.status = status;
    this.field = refusal?.field;
    this.detail = refusal?.detail;
  }
}

const FIELDS: readonly ProfileField[] = ['name', 'phone', 'phoneWhatsapp', 'phoneTelegram', 'bio'];
const REFUSALS: readonly ProfileRefusal[] = [
  'TooShort',
  'TooLong',
  'InvalidPhone',
  'PhoneRequired',
  'UnknownField',
  'EmptyBody',
  'Invalid',
];

const OWN_PROFILE = '/me/profile';
const OWN_AVATAR = `${OWN_PROFILE}/avatar`;

async function send(http: HttpTransport, method: string, path: string, body?: unknown): Promise<Response> {
  try {
    return await http(method, path, body === undefined ? undefined : { body: JSON.stringify(body) });
  } catch {
    throw new ProfileApiError('NetworkError', 0, 'Network failure.');
  }
}

async function throwForStatus(res: Response): Promise<never> {
  if (res.status === 401) throw new ProfileApiError('Unauthorized', 401, 'Unauthorized.');
  if (res.status === 404) throw new ProfileApiError('NotFound', 404, 'Profile not found.');
  if (res.status === 429) throw new ProfileApiError('TooManyRequests', 429, 'Too many attempts.');
  if (res.status === 400) {
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const field = FIELDS.find((f) => f === body.field);
    const detail = REFUSALS.find((d) => d === body.detail);
    throw new ProfileApiError('BadRequest', 400, 'Profile update refused.', { field, detail });
  }
  throw new ProfileApiError('Unknown', res.status, `Failed (${res.status})`);
}

export function createProfileApi(http: HttpTransport) {
  return {
    async getProfile(): Promise<Profile> {
      const res = await send(http, 'GET', OWN_PROFILE);
      if (!res.ok) await throwForStatus(res);
      return (await res.json()) as Profile;
    },

    /** Writes the fields present and returns the profile after the write. */
    async updateProfile(input: UpdateProfileInput): Promise<Profile> {
      const res = await send(http, 'PATCH', OWN_PROFILE, input);
      if (!res.ok) await throwForStatus(res);
      return (await res.json()) as Profile;
    },

    /**
     * Someone's read-only profile. Any miss — an unknown id, a user who is not
     * active — is the same `NotFound`.
     */
    async getUserProfile(id: string): Promise<UserProfileView> {
      const res = await send(http, 'GET', `/users/${encodeURIComponent(id)}/profile`);
      if (!res.ok) await throwForStatus(res);
      return (await res.json()) as UserProfileView;
    },

    /** Step 1 of a photo upload: reserves the key and returns the presigned PUT. */
    async presignAvatar(input: PresignAvatarInput): Promise<AvatarUpload> {
      const res = await send(http, 'POST', `${OWN_AVATAR}/presign`, input);
      if (!res.ok) await throwForStatus(res);
      return (await res.json()) as AvatarUpload;
    },

    /**
     * Step 2: the bytes, straight to the storage. A plain `fetch` on purpose —
     * the address is already signed, and it must not receive the API token.
     * The signature covers the type and the length, so the blob is sent as it is.
     */
    async uploadAvatar(uploadUrl: string, blob: Blob): Promise<void> {
      let res: Response;
      try {
        res = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': blob.type }, body: blob });
      } catch {
        throw new ProfileApiError('UploadFailed', 0, 'Upload failed.');
      }
      if (!res.ok) throw new ProfileApiError('UploadFailed', res.status, `Upload failed (${res.status})`);
    },

    /** Step 3: the API checks the stored object and returns the profile with its new photo. */
    async finalizeAvatar(): Promise<Profile> {
      const res = await send(http, 'POST', `${OWN_AVATAR}/finalize`);
      if (!res.ok) await throwForStatus(res);
      return (await res.json()) as Profile;
    },

    /** Removes the photo; the profile comes back with `avatarUrl: null`. */
    async removeAvatar(): Promise<Profile> {
      const res = await send(http, 'DELETE', OWN_AVATAR);
      if (!res.ok) await throwForStatus(res);
      return (await res.json()) as Profile;
    },
  };
}

/**
 * The initials an avatar shows while there is no photo: the first letter of the
 * first and of the last word of the name, or one letter for a single word.
 */
export function profileInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  const first = Array.from(words[0])[0] ?? '';
  const last = words.length > 1 ? (Array.from(words[words.length - 1])[0] ?? '') : '';
  return (first + last).toUpperCase();
}

/** The first word of the name: what the navigation chip shows. */
export function profileFirstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? '';
}
