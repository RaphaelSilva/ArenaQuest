import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { MiddlewareHandler } from 'hono';
import type { ProfileController } from '@api/controllers/profile.controller';
import { ProfileSchema } from '@api/openapi/components/entities';
import { ErrorBody } from '@api/openapi/components/errors';
import { respondNoContent, respondWith } from '@api/routes/_shared/envelope';

/**
 * The caller's own profile (RFC 0031 §5), its photo (§6) and the request to
 * change its e-mail (§8; the confirmation is anonymous and lives under
 * `/auth`). Mounted under `/v1/me`, whose sub-app
 * already applies `authGuard`; any role may call it and the subject is always
 * the token's `sub` — nothing in the path, the query or the body names a user.
 */

const TAGS = ['me:profile'];
const SECURITY = [{ bearerAuth: [] }];

const json = <T extends z.ZodTypeAny>(schema: T) => ({ content: { 'application/json': { schema } } });
const error = (description: string) => ({ description, ...json(ErrorBody) });

const notFound = error('`NotFound` — the token names a user that no longer exists');

/**
 * The documented body. Every field is `unknown` on purpose: the controller's
 * strict schema is the one validator, so a wrong type, an unknown key and a
 * broken rule all answer with the same `400 BadRequest` + `field` shape. The
 * `.openapi()` metadata is what the document shows.
 */
const UpdateProfileBodySchema = z
  .object({
    name: z.unknown().optional().openapi({ type: 'string', description: 'Trimmed, 2 to 80 characters', example: 'Ana Souza' }),
    phone: z.unknown().optional().openapi({
      type: ['string', 'null'],
      description: '`null` or `""` clears it (and both marks); otherwise 10 to 15 digits once everything else is stripped',
      example: '+55 (11) 98765-4321',
    }),
    phoneWhatsapp: z.unknown().optional().openapi({ type: 'boolean', description: '`true` needs a number: the one in this body, or the stored one when `phone` is absent' }),
    phoneTelegram: z.unknown().optional().openapi({ type: 'boolean', description: '`true` needs a number: the one in this body, or the stored one when `phone` is absent' }),
    bio: z.unknown().optional().openapi({ type: 'string', description: 'Markdown. Sanitised (image syntax becomes its alt text, raw HTML tags are removed), then at most 500 characters', example: 'Faixa preta, **2º dan**.' }),
  })
  .passthrough()
  .openapi('UpdateProfileBody', { additionalProperties: false });

export const getMyProfileRoute = createRoute({
  method: 'get',
  path: '/profile',
  summary: 'Get my profile',
  description:
    'The caller\'s own profile. A user who never saved one reads as the empty profile (`phone: null`, both marks `false`, `bio: ""`); reading never creates a row. Sent with `Cache-Control: private, no-store`.',
  tags: TAGS,
  security: SECURITY,
  responses: {
    200: { description: 'The profile', ...json(ProfileSchema) },
    404: notFound,
  },
});

export const updateMyProfileRoute = createRoute({
  method: 'patch',
  path: '/profile',
  summary: 'Update my profile',
  description:
    'Writes the fields present, and only those. The body is **strict**: an unknown key (`email`, `status`, `roles`) is a `400`, never silently dropped, and an empty body is a `400`. A body that clears `phone` stores both marks as `false`. A refusal is `400 BadRequest` with `field` naming the offending field when there is one (`name`, `phone`, `phoneWhatsapp`, `phoneTelegram`, `bio`) and writes nothing. Sent with `Cache-Control: private, no-store`.',
  tags: TAGS,
  security: SECURITY,
  request: { body: { ...json(UpdateProfileBodySchema), required: true } },
  responses: {
    200: { description: 'The profile after the write', ...json(ProfileSchema) },
    400: error('`BadRequest` — `field` names the offending field when there is one; `detail` is a fixed code'),
    404: notFound,
  },
});

/**
 * Documented like the profile write: every field `unknown`, the controller's
 * strict schema being the one validator.
 */
const PresignAvatarBodySchema = z
  .object({
    fileName: z.unknown().openapi({ type: 'string', description: 'The original file name, 1 to 255 characters; it only names the stored object', example: 'foto.jpg' }),
    contentType: z.unknown().openapi({ type: 'string', enum: ['image/jpeg', 'image/png', 'image/webp'], example: 'image/jpeg' }),
    sizeBytes: z.unknown().openapi({ type: 'integer', description: 'The exact size of the file to upload, at most 5 MB (5 242 880 bytes)', example: 48213 }),
  })
  .passthrough()
  .openapi('PresignAvatarBody', { additionalProperties: false });

const AvatarUploadSchema = z
  .object({
    uploadUrl: z.string().openapi({ description: 'Presigned PUT. Send the file as the body, with `Content-Type` equal to the declared `contentType`', example: 'https://storage.example.com/avatars/…?X-Amz-Signature=…' }),
    expiresAt: z.string().openapi({ description: 'ISO-8601 instant the URL stops working (one hour)', example: '2026-12-20T13:00:00.000Z' }),
  })
  .openapi('AvatarUpload');

export const presignMyAvatarRoute = createRoute({
  method: 'post',
  path: '/profile/avatar/presign',
  summary: 'Start a profile photo upload',
  description:
    'Reserves a key under `avatars/{userId}/` and returns a presigned PUT for it. The body is **strict**. `contentType` must be `image/jpeg`, `image/png` or `image/webp` and `sizeBytes` at most 5 MB. An earlier upload that was never finalized is deleted. The current photo keeps being shown until `finalize` succeeds. Limited to 10 per hour per user, every attempt counted. Sent with `Cache-Control: private, no-store`.',
  tags: TAGS,
  security: SECURITY,
  request: { body: { ...json(PresignAvatarBodySchema), required: true } },
  responses: {
    200: { description: 'Where to PUT the file, and until when', ...json(AvatarUploadSchema) },
    400: error('`BadRequest` — `field` is `fileName`, `contentType` or `sizeBytes` when there is one; `detail` is `Invalid`, `UnknownField`, `UnsupportedMediaType` or `FileTooLarge` (with `maxBytes`)'),
    404: notFound,
    429: error('`TooManyRequests` — over 10 presigns in an hour; `retryAfterSeconds` and the `Retry-After` header say when to try again'),
    502: error('`StorageUnavailable` — the storage could not be reached; nothing changed'),
  },
});

export const finalizeMyAvatarRoute = createRoute({
  method: 'post',
  path: '/profile/avatar/finalize',
  summary: 'Finish a profile photo upload',
  description:
    'Takes no body. Checks the uploaded object — its length within the 5 MB ceiling, its stored type when the storage reports one, and the declared image type\'s signature in its first bytes — then makes it the photo and deletes the one it replaced. A failed check deletes the uploaded object and forgets the upload; the previous photo is untouched. Sent with `Cache-Control: private, no-store`.',
  tags: TAGS,
  security: SECURITY,
  responses: {
    200: { description: 'The profile, `avatarUrl` pointing at the new photo', ...json(ProfileSchema) },
    404: notFound,
    409: error('`AVATAR_NOT_PENDING` — no upload is waiting (none presigned, already finalized, or replaced by a newer presign)'),
    422: error('`UPLOAD_MISMATCH` — the stored file is not an image of the declared type or is over the limit; it was deleted. `NotUploaded` — nothing was PUT yet; the upload is still waiting'),
    502: error('`StorageUnavailable` — the storage could not be reached; the upload is still waiting'),
  },
});

export const deleteMyAvatarRoute = createRoute({
  method: 'delete',
  path: '/profile/avatar',
  summary: 'Remove my profile photo',
  description:
    'Removes the photo and any upload still waiting, with their stored objects. Idempotent: with no photo it is still a `200`. Sent with `Cache-Control: private, no-store`.',
  tags: TAGS,
  security: SECURITY,
  responses: {
    200: { description: 'The profile, `avatarUrl: null`', ...json(ProfileSchema) },
    404: notFound,
  },
});

/** Documented like the profile write: the controller's strict schema is the one validator. */
const RequestEmailChangeBodySchema = z
  .object({
    newEmail: z.unknown().openapi({ type: 'string', format: 'email', description: 'The address to sign in with from now on. Trimmed and lower-cased; at most 254 characters; not the current one', example: 'ana.nova@example.com' }),
    currentPassword: z.unknown().openapi({ type: 'string', description: 'The account\'s current password', example: 'password123' }),
  })
  .passthrough()
  .openapi('RequestEmailChangeBody', { additionalProperties: false });

export const requestMyEmailChangeRoute = createRoute({
  method: 'post',
  path: '/email-change',
  summary: 'Ask to change my e-mail',
  description:
    'Starts a change of the e-mail the caller signs in with. Nothing changes yet: a link, good for one hour and usable once, is mailed to the **new** address, and `POST /v1/auth/confirm-email-change` applies it. A new request replaces the earlier one, whose link stops working; until it is confirmed, cancelled or expired, `GET /v1/me/profile` reports the address as `pendingEmail`. The body is **strict**. The answer is `202` with no body whether or not the address already belongs to another account — in that case no mail is sent. Limited to 3 per hour per user; every attempt that reaches the password check counts, a wrong password included. Sent with `Cache-Control: private, no-store`.',
  tags: TAGS,
  security: SECURITY,
  request: { body: { ...json(RequestEmailChangeBodySchema), required: true } },
  responses: {
    202: { description: 'Accepted — no body. The link was mailed to the new address, unless another account holds it' },
    400: error('`InvalidCurrentPassword` — the password does not match; nothing stored, no mail. `BadRequest` — `field` is `newEmail` or `currentPassword` when there is one; `detail` is `Invalid`, `UnknownField` or `SameEmail` (the address is already the account\'s)'),
    404: notFound,
    409: error('`EMAIL_CHANGE_UNAVAILABLE` — the account has no password (it signs in through Google), so its e-mail cannot be changed here'),
    429: error('`TooManyRequests` — over 3 requests in an hour; `retryAfterSeconds` and the `Retry-After` header say when to try again'),
  },
});

export const cancelMyEmailChangeRoute = createRoute({
  method: 'delete',
  path: '/email-change',
  summary: 'Cancel my pending e-mail change',
  description:
    'Forgets the pending request: its link stops working and `pendingEmail` goes back to `null`. Idempotent: with nothing pending it is still a `204`. Sent with `Cache-Control: private, no-store`.',
  tags: TAGS,
  security: SECURITY,
  responses: {
    204: { description: 'No pending e-mail change — no body' },
  },
});

/** Set after the handler, so a refusal — a `400`, a `404` — carries it too. */
const privateNoStore: MiddlewareHandler = async (c, next) => {
  await next();
  c.header('Cache-Control', 'private, no-store');
};

export function buildMeProfileRouter(deps: { controller: ProfileController }): OpenAPIHono {
  const { controller } = deps;
  const router = new OpenAPIHono({
    // A body that is not a JSON object at all: same code as every other refusal here.
    defaultHook: (result, c) => {
      if (!result.success) return c.json({ error: 'BadRequest', detail: 'Invalid' }, 400);
    },
  });

  router.use('/profile', privateNoStore);
  router.use('/profile/*', privateNoStore);
  router.use('/email-change', privateNoStore);

  router.openapi(getMyProfileRoute, async (c) => {
    const result = await controller.getOwn(c.get('user').sub);
    return respondWith(c, result) as any;
  });

  router.openapi(updateMyProfileRoute, async (c) => {
    const result = await controller.updateOwn(c.get('user').sub, c.req.valid('json'));
    return respondWith(c, result) as any;
  });

  router.openapi(presignMyAvatarRoute, async (c) => {
    const result = await controller.presignAvatar(c.get('user').sub, c.req.valid('json'));
    if (!result.ok && result.status === 429) {
      c.header('Retry-After', String(result.meta?.retryAfterSeconds ?? 1));
    }
    return respondWith(c, result) as any;
  });

  router.openapi(finalizeMyAvatarRoute, async (c) => {
    const result = await controller.finalizeAvatar(c.get('user').sub);
    return respondWith(c, result) as any;
  });

  router.openapi(deleteMyAvatarRoute, async (c) => {
    const result = await controller.deleteAvatar(c.get('user').sub);
    return respondWith(c, result) as any;
  });

  router.openapi(requestMyEmailChangeRoute, async (c) => {
    const result = await controller.requestEmailChange(c.get('user').sub, c.req.valid('json'));
    if (result.ok) return c.body(null, 202) as any;
    if (result.status === 429) {
      c.header('Retry-After', String(result.meta?.retryAfterSeconds ?? 1));
    }
    return respondWith(c, result) as any;
  });

  router.openapi(cancelMyEmailChangeRoute, async (c) => {
    const result = await controller.cancelEmailChange(c.get('user').sub);
    return respondNoContent(c, result) as any;
  });

  return router;
}
