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

export type ProfileApiErrorCode = 'BadRequest' | 'Unauthorized' | 'NotFound' | 'NetworkError' | 'Unknown';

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
