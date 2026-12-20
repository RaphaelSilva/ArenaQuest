import { z } from 'zod';
import type {
  IUserProfileRepository,
  IUserRepository,
  OwnProfileRecord,
  UpsertUserProfileInput,
} from '@arenaquest/shared/ports';
import { ROLES } from '@arenaquest/shared/constants/roles';
import { normalizePhone } from '@arenaquest/shared/domain/contact/phone';
import { sanitizeProfileBio } from '@arenaquest/shared/domain/profile/bio';
import {
  PROFILE_BIO_MAX,
  PROFILE_NAME_MAX,
  PROFILE_NAME_MIN,
} from '@arenaquest/shared/domain/profile/limits';
import type { ControllerResult } from '@api/core/result';

/**
 * The caller's own profile, as `GET` and `PATCH /v1/me/profile` answer it
 * (RFC 0031 section 5).
 */
export interface OwnProfile {
  id: string;
  name: string;
  email: string;
  /** Digits, or `null`. */
  phone: string | null;
  phoneWhatsapp: boolean;
  phoneTelegram: boolean;
  /** Markdown source. */
  bio: string;
  /** Always `null` until the photo routes exist (Task 07). */
  avatarUrl: string | null;
  hasPassword: boolean;
  /** Always `null` until the e-mail change exists (Task 09). */
  pendingEmail: string | null;
}

/**
 * Someone's profile as another signed-in user reads it:
 * `GET /v1/users/{id}/profile` (RFC 0031 section 10). No `hasPassword`, no
 * `pendingEmail`, no role, status or timestamp, for any caller.
 */
export interface UserProfileView {
  id: string;
  name: string;
  /** Markdown source, already sanitised. */
  bio: string;
  /** Always `null` until the photo routes exist (Task 07). */
  avatarUrl: string | null;
  /** `null` unless the caller is the profile's owner, an admin or a content creator. */
  contact: {
    email: string;
    /** Digits, or `null`. */
    phone: string | null;
    phoneWhatsapp: boolean;
    phoneTelegram: boolean;
  } | null;
}

/** The roles that read contact data on someone else's profile. A tutor sees what a student sees. */
const CONTACT_READER_ROLES: readonly string[] = [ROLES.ADMIN, ROLES.CONTENT_CREATOR];

/** The fields a profile write may carry — and the only values of `meta.field`. */
export const PROFILE_FIELDS = ['name', 'phone', 'phoneWhatsapp', 'phoneTelegram', 'bio'] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];

/**
 * Ceilings on the *typed* text, far above anything legitimate: they only bound
 * the work done on a hostile body. The real limits are applied below, on the
 * trimmed name and on the sanitised bio.
 */
const RAW_NAME_MAX = 1_000;
const RAW_PHONE_MAX = 100;
const RAW_BIO_MAX = 20_000;

/**
 * `PATCH /v1/me/profile`. **Strict**: an unknown key (`email`, `status`,
 * `roles`) is a `400`, never silently dropped. Only shapes are checked here;
 * the rules that need trimming, normalising or sanitising first live in
 * `updateOwn`, so each can name its field.
 */
export const UpdateOwnProfileSchema = z
  .object({
    name: z.string().max(RAW_NAME_MAX).optional(),
    phone: z.string().max(RAW_PHONE_MAX).nullable().optional(),
    phoneWhatsapp: z.boolean().optional(),
    phoneTelegram: z.boolean().optional(),
    bio: z.string().max(RAW_BIO_MAX).optional(),
  })
  .strict();

const NOT_FOUND = { ok: false, status: 404, error: 'NotFound' } as const;

/**
 * A `400` that says which field to mark. `detail` is a fixed code — it never
 * echoes what was sent, so no name, phone or bio text reaches an error body.
 */
function invalid(field: ProfileField | null, detail: string): ControllerResult<never> {
  return { ok: false, status: 400, error: 'BadRequest', meta: field ? { field, detail } : { detail } };
}

function isProfileField(value: unknown): value is ProfileField {
  return (PROFILE_FIELDS as readonly unknown[]).includes(value);
}

function toOwnProfile(record: OwnProfileRecord): OwnProfile {
  return {
    id: record.profile.userId,
    name: record.name,
    email: record.email,
    phone: record.profile.phone,
    phoneWhatsapp: record.profile.phoneWhatsapp,
    phoneTelegram: record.profile.phoneTelegram,
    bio: record.profile.bio,
    avatarUrl: null,
    hasPassword: record.hasPassword,
    pendingEmail: null,
  };
}

export class ProfileController {
  constructor(
    private readonly profiles: IUserProfileRepository,
    private readonly users: IUserRepository,
  ) {}

  /** The subject is always the token's `sub`; a read never writes. */
  async getOwn(userId: string): Promise<ControllerResult<OwnProfile>> {
    const record = await this.profiles.get(userId);
    if (!record) return NOT_FOUND;
    return { ok: true, data: toOwnProfile(record) };
  }

  async updateOwn(userId: string, input: unknown): Promise<ControllerResult<OwnProfile>> {
    const parsed = UpdateOwnProfileSchema.safeParse(input);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      if (issue?.code === 'unrecognized_keys') return invalid(null, 'UnknownField');
      const field = issue?.path[0];
      return invalid(isProfileField(field) ? field : null, 'Invalid');
    }
    const body = parsed.data;
    if (PROFILE_FIELDS.every((field) => body[field] === undefined)) return invalid(null, 'EmptyBody');

    const current = await this.profiles.get(userId);
    if (!current) return NOT_FOUND;

    // ── name ────────────────────────────────────────────────────────────────
    let name: string | undefined;
    if (body.name !== undefined) {
      name = body.name.trim();
      if (name.length < PROFILE_NAME_MIN) return invalid('name', 'TooShort');
      if (name.length > PROFILE_NAME_MAX) return invalid('name', 'TooLong');
    }

    // ── phone and its marks ─────────────────────────────────────────────────
    const write: UpsertUserProfileInput = {};
    if (body.phone !== undefined) {
      if (body.phone === null || body.phone.trim() === '') {
        write.phone = null;
      } else {
        const digits = normalizePhone(body.phone);
        if (digits === '') return invalid('phone', 'InvalidPhone');
        write.phone = digits;
      }
    }
    // The number a mark would describe: the one in this body, else the stored one.
    const resultingPhone = write.phone !== undefined ? write.phone : current.profile.phone;
    if (body.phoneWhatsapp === true && resultingPhone === null) {
      return invalid('phoneWhatsapp', 'PhoneRequired');
    }
    if (body.phoneTelegram === true && resultingPhone === null) {
      return invalid('phoneTelegram', 'PhoneRequired');
    }
    if (body.phoneWhatsapp !== undefined) write.phoneWhatsapp = body.phoneWhatsapp;
    if (body.phoneTelegram !== undefined) write.phoneTelegram = body.phoneTelegram;

    // ── bio ─────────────────────────────────────────────────────────────────
    if (body.bio !== undefined) {
      const bio = sanitizeProfileBio(body.bio);
      // Counted on what would be stored, not on what was typed.
      if (bio.length > PROFILE_BIO_MAX) return invalid('bio', 'TooLong');
      write.bio = bio;
    }

    // Every rule passed: nothing above this line has written anything.
    if (name !== undefined) {
      // The existing port method, which already refuses the `system` user.
      await this.users.update(userId, { name });
    }
    if (Object.keys(write).length > 0) {
      await this.profiles.upsert(userId, write);
    }

    const updated = await this.profiles.get(userId);
    if (!updated) return NOT_FOUND;
    return { ok: true, data: toOwnProfile(updated) };
  }

  /**
   * The read-only view of `targetId` for the caller. Any miss — an unknown id,
   * a user who is not active — is the one `404`; this method never answers
   * `403`, so it says nothing about which ids exist.
   *
   * Contact data is **not read** unless the caller is the owner or holds a
   * staff role: the decision is taken before `getContact`, never by trimming
   * its result.
   */
  async viewUser(
    callerId: string,
    callerRoles: readonly string[],
    targetId: string,
  ): Promise<ControllerResult<UserProfileView>> {
    const pub = await this.profiles.getPublic(targetId);
    if (!pub) return NOT_FOUND;

    const mayReadContact =
      callerId === pub.userId || callerRoles.some((role) => CONTACT_READER_ROLES.includes(role));
    let contact: UserProfileView['contact'] = null;
    if (mayReadContact) {
      const record = await this.profiles.getContact(pub.userId);
      // Gone between the two reads (deactivated, deleted): the same miss.
      if (!record) return NOT_FOUND;
      contact = {
        email: record.email,
        phone: record.phone,
        phoneWhatsapp: record.phoneWhatsapp,
        phoneTelegram: record.phoneTelegram,
      };
    }

    return {
      ok: true,
      data: { id: pub.userId, name: pub.name, bio: pub.bio, avatarUrl: null, contact },
    };
  }
}
