import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { MiddlewareHandler } from 'hono';
import type { ProfileController } from '@api/controllers/profile.controller';
import { ProfileSchema } from '@api/openapi/components/entities';
import { ErrorBody } from '@api/openapi/components/errors';
import { respondWith } from '@api/routes/_shared/envelope';

/**
 * The caller's own profile (RFC 0031 §5). Mounted under `/v1/me`, whose sub-app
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

  router.openapi(getMyProfileRoute, async (c) => {
    const result = await controller.getOwn(c.get('user').sub);
    return respondWith(c, result) as any;
  });

  router.openapi(updateMyProfileRoute, async (c) => {
    const result = await controller.updateOwn(c.get('user').sub, c.req.valid('json'));
    return respondWith(c, result) as any;
  });

  return router;
}
