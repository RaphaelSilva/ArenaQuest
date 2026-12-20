import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { ProfileController } from '@api/controllers/profile.controller';
import { ErrorBody } from '@api/openapi/components/errors';
import { respondWith } from '@api/routes/_shared/envelope';
import type { IRateLimiter } from '@arenaquest/shared/ports';

/**
 * The confirmation of an e-mail change (RFC 0031 §8). It sits under `/auth`,
 * beside `activate` and `reset-password`: it has no role, it has a token. The
 * request and its cancel are the caller's own and live under `/v1/me`.
 */

const json = <T extends z.ZodTypeAny>(schema: T) => ({ content: { 'application/json': { schema } } });
const error = (description: string) => ({ description, ...json(ErrorBody) });

/** The documented body; the controller's strict schema is the one validator. */
const ConfirmEmailChangeBodySchema = z
  .object({
    token: z.unknown().openapi({ type: 'string', description: 'The `token` query parameter of the link mailed to the new address', example: 'some-email-change-token' }),
  })
  .passthrough()
  .openapi('ConfirmEmailChangeBody', { additionalProperties: false });

export const confirmEmailChangeRoute = createRoute({
  method: 'post',
  path: '/confirm-email-change',
  summary: 'Confirm an e-mail change',
  description:
    'Anonymous: the token is the credential. A valid token makes the requested address the one the account signs in with, is spent, revokes every refresh token of the user (every session must sign in again; an access token already issued lives out its 15 minutes) and mails a notice to the old address. The body is **strict**. Limited per IP, like `activate`.',
  tags: ['auth'],
  request: { body: { ...json(ConfirmEmailChangeBodySchema), required: true } },
  responses: {
    200: { description: 'The e-mail was changed — no body' },
    400: error('`InvalidToken` — the token is unknown, already used or expired; nothing changed. `BadRequest` — the body is not `{ token }`; `detail` is `Invalid` or `UnknownField`'),
    409: error('`EMAIL_TAKEN` — another account took the address since the request; nothing changed and the token is spent'),
    429: error('`TooManyRequests` — too many attempts from this address; the `Retry-After` header says when to try again'),
  },
});

function extractIp(header: string | undefined): string {
  return header && header.length > 0 ? header : 'unknown';
}

export function buildEmailChangeRouter(deps: { controller: ProfileController; limiter: IRateLimiter }): OpenAPIHono {
  const { controller, limiter } = deps;
  const router = new OpenAPIHono({
    // A body that is not a JSON object at all: same code as the controller's refusals.
    defaultHook: (result, c) => {
      if (!result.success) return c.json({ error: 'BadRequest', detail: 'Invalid' }, 400);
    },
  });

  router.openapi(confirmEmailChangeRoute, async (c) => {
    const ip = extractIp(c.req.header('cf-connecting-ip'));

    try {
      const state = await limiter.peek(ip);
      if (!state.allowed) {
        c.header('Retry-After', String(state.retryAfterSeconds ?? 1));
        return c.json({ error: 'TooManyRequests' }, 429) as any;
      }
    } catch (err) {
      console.error('[rate-limit] confirm-email-change peek failed, failing open', err instanceof Error ? err.name : 'Error');
    }

    const result = await controller.confirmEmailChange(c.req.valid('json'));

    // Every attempt counts, as on `activate`: a token is guessed by trying.
    try {
      await limiter.hit(ip);
    } catch (err) {
      console.error('[rate-limit] confirm-email-change hit failed', err instanceof Error ? err.name : 'Error');
    }

    if (result.ok) return c.body(null, 200) as any;
    return respondWith(c, result) as any;
  });

  return router;
}
