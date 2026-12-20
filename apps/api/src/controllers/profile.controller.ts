import { z } from 'zod';
import type {
  IAuthAdapter,
  IEmailChangeRepository,
  IMailer,
  IRateLimiter,
  IRefreshTokenRepository,
  IStorageAdapter,
  IUserProfileRepository,
  IUserRepository,
  OwnProfileRecord,
  UpsertUserProfileInput,
} from '@arenaquest/shared/ports';
import { ROLES } from '@arenaquest/shared/constants/roles';
import { normalizePhone } from '@arenaquest/shared/domain/contact/phone';
import { sanitizeProfileBio } from '@arenaquest/shared/domain/profile/bio';
import { isImageMediaType } from '@arenaquest/shared/domain/media/limits';
import {
  AVATAR_MAX_BYTES,
  PROFILE_BIO_MAX,
  PROFILE_NAME_MAX,
  PROFILE_NAME_MIN,
} from '@arenaquest/shared/domain/profile/limits';
import { toMilliseconds } from '@arenaquest/shared/domain/time';
import { sanitizeFileName } from '@arenaquest/shared/utils/sanitize-file-name';
import { renderEmailChangeConfirmEmail } from '@api/mail/templates/email-change-confirm-email';
import { renderEmailChangedNoticeEmail } from '@api/mail/templates/email-changed-notice-email';
import { matchesSignature, SUBMISSION_SIGNATURE_BYTES } from '@api/controllers/submissions.controller';
import type { ControllerResult } from '@api/core/result';

/** Lifetime of the presigned PUT of a photo upload (RFC 0031 section 6), in seconds. */
export const AVATAR_UPLOAD_URL_TTL_SECONDS = 3600;

/** Lifetime of `avatarUrl`, a presigned GET (RFC 0031 section 6), in seconds. */
export const AVATAR_DOWNLOAD_URL_TTL_SECONDS = 3600;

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
  /** A presigned GET of the photo, good for one hour, or `null` without one. */
  avatarUrl: string | null;
  hasPassword: boolean;
  /** The address of an e-mail change waiting for its confirmation link, or `null` (RFC 0031 section 8). */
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
  /** A presigned GET of the photo, good for one hour, or `null` without one. */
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

/**
 * `POST /v1/me/profile/avatar/presign`. **Strict**, like the profile write.
 * Only shapes are checked here; the type and the ceiling are checked in
 * `presignAvatar` against the shared media table, so each names its field.
 */
export const PresignAvatarSchema = z
  .object({
    fileName: z.string().min(1).max(255),
    contentType: z.string().min(1).max(100),
    sizeBytes: z.number().int().positive(),
  })
  .strict();

/** What a presign answers: where to PUT the file, and until when. */
export interface AvatarUpload {
  uploadUrl: string;
  /** ISO-8601 instant the presigned PUT stops working. */
  expiresAt: string;
}

/** The fields of a presign body — and the only values of its `meta.field`. */
const AVATAR_FIELDS = ['fileName', 'contentType', 'sizeBytes'] as const;
type AvatarField = (typeof AVATAR_FIELDS)[number];

/** Life of an e-mail change link (RFC 0031 section 8): the password-reset token's. */
export const EMAIL_CHANGE_TOKEN_TTL_MS = toMilliseconds(1, 'hours');
const EMAIL_CHANGE_TOKEN_BYTES = 32;

/** The longest address a mailbox can have (RFC 5321). */
const EMAIL_MAX = 254;
const RAW_PASSWORD_MAX = 1_000;
const RAW_TOKEN_MAX = 512;

/**
 * `POST /v1/me/email-change`. **Strict**, like the profile write. The address
 * is trimmed and lower-cased before it is checked, as registration does.
 */
export const RequestEmailChangeSchema = z
  .object({
    newEmail: z.string().max(RAW_NAME_MAX).trim().toLowerCase().email().max(EMAIL_MAX),
    currentPassword: z.string().min(1).max(RAW_PASSWORD_MAX),
  })
  .strict();

/** `POST /v1/auth/confirm-email-change`. **Strict**. */
export const ConfirmEmailChangeSchema = z.object({ token: z.string().min(1).max(RAW_TOKEN_MAX) }).strict();

/** The fields of an e-mail change request — and the only values of its `meta.field`. */
const EMAIL_CHANGE_FIELDS = ['newEmail', 'currentPassword'] as const;
type EmailChangeField = (typeof EMAIL_CHANGE_FIELDS)[number];

/** What the e-mail change needs beyond the profile's own ports (RFC 0031 section 8). */
export interface EmailChangeDeps {
  requests: IEmailChangeRepository;
  auth: IAuthAdapter;
  refreshTokens: IRefreshTokenRepository;
  mailer: IMailer;
  /** The web origin the confirmation link points at. */
  webBaseUrl: string;
  /** Per-user request budget (`rl:email-change:`, 3 per hour). */
  rateLimiter: IRateLimiter;
}

function generateEmailChangeToken(): string {
  const bytes = new Uint8Array(EMAIL_CHANGE_TOKEN_BYTES);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

type Err = Extract<ControllerResult<never>, { ok: false }>;

const NOT_FOUND = { ok: false, status: 404, error: 'NotFound' } as const;
const AVATAR_NOT_PENDING: Err = { ok: false, status: 409, error: 'AVATAR_NOT_PENDING' };
const STORAGE_FAILED: Err = { ok: false, status: 502, error: 'StorageUnavailable' };
const INVALID_TOKEN: Err = { ok: false, status: 400, error: 'InvalidToken' };

/** An e-mail change `400`. `detail` is a fixed code: no address or password is echoed. */
function invalidEmailChange(field: EmailChangeField | null, detail: string): Err {
  return { ok: false, status: 400, error: 'BadRequest', meta: field ? { field, detail } : { detail } };
}

/** A presign `400`, shaped like every other refusal of this controller. */
function invalidAvatar(field: AvatarField | null, detail: string, extra: Record<string, unknown> = {}): Err {
  return { ok: false, status: 400, error: 'BadRequest', meta: { ...(field ? { field } : {}), detail, ...extra } };
}

/** Only the error's class name: a storage error may quote a key, and a key holds a user id. */
function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'Error';
}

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

function toOwnProfile(record: OwnProfileRecord, avatarUrl: string | null, pendingEmail: string | null): OwnProfile {
  return {
    id: record.profile.userId,
    name: record.name,
    email: record.email,
    phone: record.profile.phone,
    phoneWhatsapp: record.profile.phoneWhatsapp,
    phoneTelegram: record.profile.phoneTelegram,
    bio: record.profile.bio,
    avatarUrl,
    hasPassword: record.hasPassword,
    pendingEmail,
  };
}

export class ProfileController {
  constructor(
    private readonly profiles: IUserProfileRepository,
    private readonly users: IUserRepository,
    private readonly storage: IStorageAdapter,
    /** Per-user presign budget (`rl:avatar:`, 10 per hour). */
    private readonly avatarRateLimiter: IRateLimiter,
    /** The e-mail change (RFC 0031 section 8). */
    private readonly emailChange: EmailChangeDeps,
  ) {}

  /**
   * The photo as the two profile responses carry it: a presigned GET with a
   * one-hour life, never a public path. A profile read does not fail because
   * its photo could not be signed — it answers without one.
   */
  private async avatarUrlFor(avatar: { key: string } | null): Promise<string | null> {
    if (!avatar) return null;
    try {
      return await this.storage.getPresignedDownloadUrl(avatar.key, {
        expiresInSeconds: AVATAR_DOWNLOAD_URL_TTL_SECONDS,
      });
    } catch (error) {
      console.error(JSON.stringify({ event: 'profile.avatar_url_failed', error: errorName(error) }));
      return null;
    }
  }

  private async ownProfile(record: OwnProfileRecord): Promise<OwnProfile> {
    const pending = await this.emailChange.requests.findPendingForUser(record.profile.userId, new Date());
    return toOwnProfile(record, await this.avatarUrlFor(record.profile.avatar), pending?.newEmail ?? null);
  }

  /** Deletes `key`; `false` when storage refused. Logs the error class only. */
  private async deleteStored(key: string, event: string): Promise<boolean> {
    try {
      await this.storage.deleteObject(key);
      return true;
    } catch (error) {
      console.error(JSON.stringify({ event, error: errorName(error) }));
      return false;
    }
  }

  /**
   * Per-user presign budget. Every presign attempt counts, refused or not.
   * Fails open, like the submissions limiter: a KV outage must not take the
   * photo down with it, and one object per user still bounds storage.
   */
  private async avatarRateLimited(userId: string): Promise<Err | null> {
    try {
      const state = await this.avatarRateLimiter.peek(userId);
      if (!state.allowed) {
        return {
          ok: false,
          status: 429,
          error: 'TooManyRequests',
          meta: { retryAfterSeconds: state.retryAfterSeconds ?? 1 },
        };
      }
      await this.avatarRateLimiter.hit(userId);
    } catch (error) {
      console.error(JSON.stringify({ event: 'profile.avatar_limiter_failed', error: errorName(error) }));
    }
    return null;
  }

  /** The subject is always the token's `sub`; a read never writes. */
  async getOwn(userId: string): Promise<ControllerResult<OwnProfile>> {
    const record = await this.profiles.get(userId);
    if (!record) return NOT_FOUND;
    return { ok: true, data: await this.ownProfile(record) };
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
    return { ok: true, data: await this.ownProfile(updated) };
  }

  /**
   * `POST /v1/me/profile/avatar/presign` — rate limit (429) → body (400) →
   * the earlier pending object deleted → pending columns set → presigned PUT
   * under a server-built key. The live photo is not touched: until a finalize
   * succeeds it keeps being shown.
   */
  async presignAvatar(userId: string, input: unknown): Promise<ControllerResult<AvatarUpload>> {
    const limited = await this.avatarRateLimited(userId);
    if (limited) return limited;

    const parsed = PresignAvatarSchema.safeParse(input);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      if (issue?.code === 'unrecognized_keys') return invalidAvatar(null, 'UnknownField');
      const field = issue?.path[0];
      return invalidAvatar(
        (AVATAR_FIELDS as readonly unknown[]).includes(field) ? (field as AvatarField) : null,
        'Invalid',
      );
    }
    const body = parsed.data;
    if (!isImageMediaType(body.contentType)) return invalidAvatar('contentType', 'UnsupportedMediaType');
    if (body.sizeBytes > AVATAR_MAX_BYTES) {
      return invalidAvatar('sizeBytes', 'FileTooLarge', { maxBytes: AVATAR_MAX_BYTES });
    }

    const current = await this.profiles.get(userId);
    if (!current) return NOT_FOUND;

    const key = `avatars/${userId}/${crypto.randomUUID()}-${sanitizeFileName(body.fileName)}`;
    // Signed before anything is written: a storage that cannot sign leaves no trace.
    let uploadUrl: string;
    try {
      uploadUrl = await this.storage.getPresignedUploadUrl(key, {
        expiresInSeconds: AVATAR_UPLOAD_URL_TTL_SECONDS,
        contentType: body.contentType,
        maxSizeBytes: body.sizeBytes,
      });
    } catch (error) {
      console.error(JSON.stringify({ event: 'profile.avatar_presign_failed', error: errorName(error) }));
      return STORAGE_FAILED;
    }
    const expiresAt = new Date(Date.now() + AVATAR_UPLOAD_URL_TTL_SECONDS * 1000).toISOString();

    // The earlier upload goes first, while its key is still on the row: were
    // the delete to fail, the row keeps pointing at the object and the sweep
    // retries it.
    const earlier = current.pendingAvatar?.key ?? null;
    if (earlier !== null && !(await this.deleteStored(earlier, 'profile.avatar_pending_delete_failed'))) {
      return STORAGE_FAILED;
    }

    const written = await this.profiles.setPendingAvatar(userId, { key, type: body.contentType });
    if (!written) return NOT_FOUND;
    // Another presign of the same user slipped in between the read and the write.
    if (written.replacedPendingKey !== null && written.replacedPendingKey !== earlier) {
      await this.deleteStored(written.replacedPendingKey, 'profile.avatar_pending_delete_failed');
    }

    return { ok: true, data: { uploadUrl, expiresAt } };
  }

  /**
   * `POST /v1/me/profile/avatar/finalize` — promotes the pending upload only
   * when the stored object is what was declared: its length within the
   * ceiling, its type when storage reports one, and the declared image type's
   * signature in its first bytes. Anything else deletes the object and clears
   * the pending columns (`422 UPLOAD_MISMATCH`); the previous photo is not
   * touched. On success the pending key is promoted first and only then is the
   * displaced object deleted — the reverse would destroy a live photo on a
   * failed write.
   */
  async finalizeAvatar(userId: string): Promise<ControllerResult<OwnProfile>> {
    const record = await this.profiles.get(userId);
    if (!record) return NOT_FOUND;
    const pending = record.pendingAvatar;
    if (!pending) return AVATAR_NOT_PENDING;

    const stored = await this.storage.headObject(pending.key);
    if (!stored) {
      // The PUT may still be on its way: the pending upload stays.
      return {
        ok: false,
        status: 422,
        error: 'NotUploaded',
        meta: { detail: 'object not found in storage; complete the upload first' },
      };
    }

    const storedType = stored.contentType ?? stored.metadata?.contentType;
    let matches =
      isImageMediaType(pending.type) &&
      stored.size > 0 &&
      stored.size <= AVATAR_MAX_BYTES &&
      (storedType === undefined || storedType === pending.type);
    if (matches) {
      const head = await this.storage.readHead(pending.key, SUBMISSION_SIGNATURE_BYTES);
      matches = head !== null && matchesSignature(pending.type, head);
    }

    if (!matches) {
      // The object first: while it exists the row stays its only pointer, and
      // the sweep retries a delete that failed.
      if (!(await this.deleteStored(pending.key, 'profile.avatar_mismatch_delete_failed'))) return STORAGE_FAILED;
      await this.profiles.clearAvatar(userId, { scope: 'pending', key: pending.key });
      return {
        ok: false,
        status: 422,
        error: 'UPLOAD_MISMATCH',
        meta: { detail: 'the stored file is not an image of the declared type, or exceeds the size limit' },
      };
    }

    const promoted = await this.profiles.promotePendingAvatar(userId, pending.key, stored.size);
    // A newer presign replaced this upload (and deleted its object) meanwhile.
    if (!promoted) return AVATAR_NOT_PENDING;
    if (promoted.displacedKey !== null && promoted.displacedKey !== pending.key) {
      // Best effort: the new photo is already live. A leftover object is one no
      // column names, which the storage audit lists for an admin to remove.
      await this.deleteStored(promoted.displacedKey, 'profile.avatar_displaced_delete_failed');
    }

    const updated = await this.profiles.get(userId);
    if (!updated) return NOT_FOUND;
    return { ok: true, data: await this.ownProfile(updated) };
  }

  /**
   * `DELETE /v1/me/profile/avatar` — clears the live and the pending columns,
   * then deletes both objects. Idempotent: with no photo it is still a `200`.
   */
  async deleteAvatar(userId: string): Promise<ControllerResult<OwnProfile>> {
    const record = await this.profiles.get(userId);
    if (!record) return NOT_FOUND;

    const keys = await this.profiles.clearAvatar(userId, { scope: 'all' });
    if (keys.length > 0) {
      try {
        await this.storage.deleteObjects(keys);
      } catch (error) {
        // The profile already shows no photo, which is what was asked for; the
        // objects are left for the storage audit, where no column names them.
        console.error(JSON.stringify({ event: 'profile.avatar_delete_failed', error: errorName(error) }));
      }
    }

    const updated = await this.profiles.get(userId);
    if (!updated) return NOT_FOUND;
    return { ok: true, data: await this.ownProfile(updated) };
  }

  /**
   * Per-user budget of e-mail change requests. Every attempt that reaches the
   * password check counts, a wrong password included: the route verifies a
   * password, so it must not be a place to guess one. Fails open, like the
   * photo limiter.
   */
  private async emailChangeRateLimited(userId: string): Promise<Err | null> {
    try {
      const state = await this.emailChange.rateLimiter.peek(userId);
      if (!state.allowed) {
        return {
          ok: false,
          status: 429,
          error: 'TooManyRequests',
          meta: { retryAfterSeconds: state.retryAfterSeconds ?? 1 },
        };
      }
      await this.emailChange.rateLimiter.hit(userId);
    } catch (error) {
      console.error(JSON.stringify({ event: 'profile.email_change_limiter_failed', error: errorName(error) }));
    }
    return null;
  }

  /** Sends, and never lets a mail failure change the answer. Logs the error class only. */
  private async sendMail(message: Parameters<IMailer['send']>[0], event: string): Promise<void> {
    try {
      await this.emailChange.mailer.send(message);
    } catch (error) {
      console.error(JSON.stringify({ event, error: errorName(error) }));
    }
  }

  /**
   * `POST /v1/me/email-change` — body (400) → no password on the account
   * (409) → rate limit (429) → current password (400) → the request replaces
   * any earlier one and the link is mailed to the **new** address. `users.email`
   * is not touched here.
   *
   * An address another account already holds is answered exactly like a free
   * one: a request is stored — so the profile reports it as pending either
   * way — but its token is thrown away and no mail leaves, so nothing can ever
   * confirm it. The route says nothing about which addresses have an account.
   */
  async requestEmailChange(userId: string, input: unknown): Promise<ControllerResult<null>> {
    const parsed = RequestEmailChangeSchema.safeParse(input);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      if (issue?.code === 'unrecognized_keys') return invalidEmailChange(null, 'UnknownField');
      const field = issue?.path[0];
      return invalidEmailChange(
        (EMAIL_CHANGE_FIELDS as readonly unknown[]).includes(field) ? (field as EmailChangeField) : null,
        'Invalid',
      );
    }
    const { newEmail, currentPassword } = parsed.data;

    const user = await this.users.findById(userId);
    if (!user) return NOT_FOUND;
    // The port's one read that carries the password hash.
    const record = await this.users.findByEmail(user.email);
    if (!record || record.id !== userId) return NOT_FOUND;

    // Its identity is its provider account: there is no password to prove with.
    if (record.passwordHash === '') return { ok: false, status: 409, error: 'EMAIL_CHANGE_UNAVAILABLE' };
    if (newEmail === record.email.trim().toLowerCase()) return invalidEmailChange('newEmail', 'SameEmail');

    const limited = await this.emailChangeRateLimited(userId);
    if (limited) return limited;

    if (!(await this.emailChange.auth.verifyPassword(currentPassword, record.passwordHash))) {
      return { ok: false, status: 400, error: 'InvalidCurrentPassword' };
    }

    const plainToken = generateEmailChangeToken();
    await this.emailChange.requests.create({
      plainToken,
      userId,
      newEmail,
      expiresAt: new Date(Date.now() + EMAIL_CHANGE_TOKEN_TTL_MS),
    });

    const owner = await this.users.findByEmail(newEmail);
    if (owner === null) {
      const baseUrl = this.emailChange.webBaseUrl.replace(/\/+$/, '');
      const confirmUrl = `${baseUrl}/auth/confirm-email?token=${plainToken}`;
      await this.sendMail(
        renderEmailChangeConfirmEmail({ to: newEmail, name: record.name, confirmUrl }),
        'profile.email_change_mail_failed',
      );
    }

    return { ok: true, data: null };
  }

  /** `DELETE /v1/me/email-change` — forgets the pending request, so its link stops working. Idempotent. */
  async cancelEmailChange(userId: string): Promise<ControllerResult<null>> {
    await this.emailChange.requests.deleteAllForUser(userId);
    return { ok: true, data: null };
  }

  /**
   * `POST /v1/auth/confirm-email-change` — anonymous: the token is the
   * credential. The token is consumed first, whatever follows. A valid one
   * rewrites `users.email`, revokes every refresh token of the user and mails
   * a notice to the **old** address. An unknown, used or expired token is the
   * one `400 InvalidToken`; an address taken since the request is
   * `409 EMAIL_TAKEN`, with the request already spent.
   */
  async confirmEmailChange(input: unknown): Promise<ControllerResult<null>> {
    const parsed = ConfirmEmailChangeSchema.safeParse(input);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return {
        ok: false,
        status: 400,
        error: 'BadRequest',
        meta: { detail: issue?.code === 'unrecognized_keys' ? 'UnknownField' : 'Invalid' },
      };
    }

    const claim = await this.emailChange.requests.consumeByPlainToken(parsed.data.token);
    if (claim.outcome !== 'consumed') return INVALID_TOKEN;

    const user = await this.users.findById(claim.userId);
    if (!user) return INVALID_TOKEN;

    const outcome = await this.users.updateEmail(claim.userId, claim.newEmail);
    if (outcome === 'taken') return { ok: false, status: 409, error: 'EMAIL_TAKEN' };
    if (outcome !== 'updated') return INVALID_TOKEN;

    // The access token's `email` claim stays stale for at most its own life.
    await this.emailChange.refreshTokens.deleteAllForUser(claim.userId);

    await this.sendMail(
      renderEmailChangedNoticeEmail({ to: user.email, name: user.name, newEmail: claim.newEmail }),
      'profile.email_change_notice_failed',
    );

    return { ok: true, data: null };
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
      data: {
        id: pub.userId,
        name: pub.name,
        bio: pub.bio,
        avatarUrl: await this.avatarUrlFor(pub.avatar),
        contact,
      },
    };
  }
}
