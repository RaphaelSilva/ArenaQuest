import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { MiddlewareHandler } from 'hono';
import type { ControllersContext } from '@api/container';
import { authGuard } from '@api/middleware/auth-guard';
import { UserProfileViewSchema } from '@api/openapi/components/entities';
import { ErrorBody } from '@api/openapi/components/errors';
import { respondWith } from '@api/routes/_shared/envelope';

/**
 * Someone's profile, read-only (RFC 0031 §10). Mounted in `routes/public/` —
 * authenticated, non-admin — behind `authGuard`, for any role. Which data
 * arrives is decided by the controller from the token's `sub` and roles; the
 * route only hands them over. It has no rate limit of its own: ids are UUIDs
 * and the route needs a session.
 */

const PATH = '/users/{id}/profile';

const json = <T extends z.ZodTypeAny>(schema: T) => ({ content: { 'application/json': { schema } } });

export const getUserProfileRoute = createRoute({
  method: 'get',
  path: PATH,
  summary: "Get a user's profile (read-only)",
  description:
    'Name, *about me* and photo of an active user, for any signed-in role. `contact` (e-mail, phone and its two marks) is filled only when the caller is the profile\'s owner or holds `admin` or `content_creator`; for `tutor` and `student` it is `null` and the contact data is not read at all. Any miss — an unknown id, or a user who is not `active` (inactive, pending, banned, the `system` actor) — answers the same `404`; the route never answers `403`. Sent with `Cache-Control: private, no-store`.',
  tags: ['public:profiles'],
  security: [{ bearerAuth: [] }],
  request: {
    params: z.object({
      id: z.string().openapi({ param: { name: 'id', in: 'path' }, example: 'a1b2c3d4-e5f6-7890-1234-567890abcdef' }),
    }),
  },
  responses: {
    200: { description: 'The profile', ...json(UserProfileViewSchema) },
    404: { description: '`NotFound` — no active user has this id', ...json(ErrorBody) },
  },
});

/** Set after the handler, so the `404` carries it too. */
const privateNoStore: MiddlewareHandler = async (c, next) => {
  await next();
  c.header('Cache-Control', 'private, no-store');
};

export function buildProfilesRouter(slice: { controllers: ControllersContext }): OpenAPIHono {
  const { profileController } = slice.controllers;
  const router = new OpenAPIHono();

  // Hono path syntax for the one route this router owns.
  router.use('/users/:id/profile', privateNoStore, authGuard);

  router.openapi(getUserProfileRoute, async (c) => {
    const caller = c.get('user');
    const result = await profileController.viewUser(caller.sub, caller.roles, c.req.valid('param').id);
    return respondWith(c, result) as any;
  });

  return router;
}
