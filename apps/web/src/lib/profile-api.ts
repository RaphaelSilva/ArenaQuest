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

/** The fields of `POST /v1/me/email-change` a refusal may name (RFC 0031 §8). */
export type EmailChangeField = 'newEmail' | 'currentPassword';

/** The strict body of `POST /v1/me/email-change`. */
export type RequestEmailChangeInput = { newEmail: string; currentPassword: string };

/** The fixed codes a `400 BadRequest` carries in `detail`. */
export type ProfileRefusal =
  | 'TooShort'
  | 'TooLong'
  | 'InvalidPhone'
  | 'PhoneRequired'
  | 'UnknownField'
  | 'EmptyBody'
  | 'Invalid'
  /** The new address is already the account's. */
  | 'SameEmail';

export type ProfileApiErrorCode =
  | 'BadRequest'
  | 'Unauthorized'
  | 'NotFound'
  | 'TooManyRequests'
  /** `400` — the current password typed for an e-mail change does not match. */
  | 'InvalidCurrentPassword'
  /** `409` — the account has no password (Google only): its e-mail cannot be changed. */
  | 'EmailChangeUnavailable'
  /** `400` — the confirmation link is unknown, already used or expired. */
  | 'InvalidToken'
  /** `409` — another account took the address since the request; the link is spent. */
  | 'EmailTaken'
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
  readonly field?: ProfileField | EmailChangeField;
  readonly detail?: ProfileRefusal;
  /** How long a `429` asks to wait, when the API says. */
  readonly retryAfterSeconds?: number;

  constructor(
    code: ProfileApiErrorCode,
    status: number,
    message: string,
    refusal?: { field?: ProfileField | EmailChangeField; detail?: ProfileRefusal; retryAfterSeconds?: number },
  ) {
    super(message);
    this.code = code;
    this.status = status;
    this.field = refusal?.field;
    this.detail = refusal?.detail;
    this.retryAfterSeconds = refusal?.retryAfterSeconds;
  }
}

const FIELDS: readonly (ProfileField | EmailChangeField)[] = [
  'name',
  'phone',
  'phoneWhatsapp',
  'phoneTelegram',
  'bio',
  'newEmail',
  'currentPassword',
];
const REFUSALS: readonly ProfileRefusal[] = [
  'TooShort',
  'TooLong',
  'InvalidPhone',
  'PhoneRequired',
  'UnknownField',
  'EmptyBody',
  'Invalid',
  'SameEmail',
];

const OWN_PROFILE = '/me/profile';
const OWN_AVATAR = `${OWN_PROFILE}/avatar`;
const OWN_EMAIL_CHANGE = '/me/email-change';

async function send(http: HttpTransport, method: string, path: string, body?: unknown): Promise<Response> {
  try {
    return await http(method, path, body === undefined ? undefined : { body: JSON.stringify(body) });
  } catch {
    throw new ProfileApiError('NetworkError', 0, 'Network failure.');
  }
}

async function readBody(res: Response): Promise<Record<string, unknown>> {
  return (await res.json().catch(() => ({}))) as Record<string, unknown>;
}

async function throwForStatus(res: Response): Promise<never> {
  if (res.status === 401) throw new ProfileApiError('Unauthorized', 401, 'Unauthorized.');
  if (res.status === 404) throw new ProfileApiError('NotFound', 404, 'Profile not found.');
  if (res.status === 429) {
    const body = await readBody(res);
    const retry = typeof body.retryAfterSeconds === 'number' ? body.retryAfterSeconds : undefined;
    throw new ProfileApiError('TooManyRequests', 429, 'Too many attempts.', { retryAfterSeconds: retry });
  }
  if (res.status === 400) {
    const body = await readBody(res);
    if (body.error === 'InvalidCurrentPassword') {
      throw new ProfileApiError('InvalidCurrentPassword', 400, 'Wrong current password.', { field: 'currentPassword' });
    }
    if (body.error === 'InvalidToken') throw new ProfileApiError('InvalidToken', 400, 'Invalid or expired link.');
    const field = FIELDS.find((f) => f === body.field);
    const detail = REFUSALS.find((d) => d === body.detail);
    throw new ProfileApiError('BadRequest', 400, 'Profile update refused.', { field, detail });
  }
  if (res.status === 409) {
    const body = await readBody(res);
    if (body.error === 'EMAIL_CHANGE_UNAVAILABLE') {
      throw new ProfileApiError('EmailChangeUnavailable', 409, 'This account has no password.');
    }
    if (body.error === 'EMAIL_TAKEN') throw new ProfileApiError('EmailTaken', 409, 'The address was taken.');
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

    /**
     * Asks for an e-mail change (RFC 0031 §8): a link goes to the new address,
     * and the current one stays until it is opened. The `202` has no body — the
     * same answer whether or not the address is free, so it tells nothing.
     */
    async requestEmailChange(input: RequestEmailChangeInput): Promise<void> {
      const res = await send(http, 'POST', OWN_EMAIL_CHANGE, input);
      if (!res.ok) await throwForStatus(res);
    },

    /** Forgets the pending change, so its link stops working. Idempotent; `204`. */
    async cancelEmailChange(): Promise<void> {
      const res = await send(http, 'DELETE', OWN_EMAIL_CHANGE);
      if (!res.ok) await throwForStatus(res);
    },
  };
}

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? '';

/**
 * Confirms an e-mail change with the token of the mailed link. Anonymous, like
 * activation and password reset: it is called with no session and sends none,
 * so it is a plain `fetch` rather than a method of the session-bound client.
 * The `200` has no body. Afterwards every session of the user is revoked.
 */
export async function confirmEmailChange(token: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/v1/auth/confirm-email-change`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
  } catch {
    throw new ProfileApiError('NetworkError', 0, 'Network failure.');
  }
  if (res.ok) return;
  // A token that names a user who no longer exists is as dead as an expired one.
  if (res.status === 404) throw new ProfileApiError('InvalidToken', 404, 'Invalid or expired link.');
  if (res.status === 400) {
    const body = await readBody(res);
    // Any refusal of the body means the link is not one we sent.
    throw new ProfileApiError('InvalidToken', 400, body.error === 'InvalidToken' ? 'Invalid or expired link.' : 'Malformed link.');
  }
  await throwForStatus(res);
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
