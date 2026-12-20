import { OpenAPIHono } from '@hono/zod-openapi';
import { authGuard } from '@api/middleware/auth-guard';
import { buildMeAccountRouter } from '@api/routes/me/account';
import { buildMeProfileRouter } from '@api/routes/me/profile';
import { buildMeProgressRouter } from '@api/routes/me/progress';
import { buildMeGamificationRouter } from '@api/routes/me/gamification';
import { buildMeCommentsRouter } from '@api/routes/me/comments';
import { buildMeBillingRouter } from '@api/routes/me/billing';
import { buildMeNotesRouter } from '@api/routes/me/notes';
import { buildMeSubmissionsRouter } from '@api/routes/me/submissions';
import { buildMeMissionsRouter } from '@api/routes/me/missions';
import type {
  BillingContext,
  IdentityContext,
  InfraContext,
  ControllersContext,
  GamificationContext,
  ProgressContext,
  EngagementContext,
  ContentContext,
  EventsContext,
  PaymentsContext,
} from '@api/container';

export function buildMeRouter(slice: {
  identity: IdentityContext;
  infra: InfraContext;
  controllers: ControllersContext;
  gamification: GamificationContext;
  progress: ProgressContext;
  engagement: EngagementContext;
  content: ContentContext;
  billing: BillingContext;
  /** Event visibility of mission targets (RFC 0022 §8). */
  events: EventsContext;
  /** The gateway behind the caller's own checkouts (RFC 0026 §3). */
  payments?: PaymentsContext;
}): OpenAPIHono {
  const { accountController, profileController } = slice.controllers;

  const meRouter = new OpenAPIHono();

  // Enforce authGuard on all /me routes at sub-app level
  meRouter.use('*', authGuard);

  // 1. Account profile router
  meRouter.route('/', buildMeAccountRouter({ controller: accountController }));

  // 1b. The caller's own profile (RFC 0031 §5).
  meRouter.route('/', buildMeProfileRouter({ controller: profileController }));

  // 2. Progress router
  meRouter.route('/', buildMeProgressRouter(slice));

  // 3. Gamification router
  meRouter.route('/', buildMeGamificationRouter(slice));

  // 3b. One mission, join, leave and the manual check (RFC 0022 §6).
  meRouter.route('/', buildMeMissionsRouter(slice));

  // 4. Comments authored writes router
  meRouter.route('/', buildMeCommentsRouter({ engagement: slice.engagement }));

  // 5. The caller's own billing statement. It rides the sub-app `authGuard`
  //    above and adds no guard of its own — billing reports, it never gates.
  meRouter.route('/', buildMeBillingRouter({ billing: slice.billing, payments: slice.payments }));

  // 6. The caller's own notes across topics (RFC 0016 §5).
  meRouter.route('/', buildMeNotesRouter(slice));

  // 7. The caller's own submissions across topics, and moving them (RFC 0020 §6, §10).
  meRouter.route('/', buildMeSubmissionsRouter(slice));

  return meRouter;
}
