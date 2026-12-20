import { JwtAuthAdapter } from '@api/adapters/auth';
import { D1UserRepository } from '@api/adapters/db/d1-user-repository';
import { D1UserProfileRepository } from '@api/adapters/db/d1-user-profile-repository';
import { D1RefreshTokenRepository } from '@api/adapters/db/d1-refresh-token-repository';
import { D1TopicNodeRepository } from '@api/adapters/db/d1-topic-node-repository';
import { D1TagRepository } from '@api/adapters/db/d1-tag-repository';
import { D1MediaRepository } from '@api/adapters/db/d1-media-repository';
import { D1TaskRepository } from '@api/adapters/db/d1-task-repository';
import { D1TaskStageRepository } from '@api/adapters/db/d1-task-stage-repository';
import { D1TaskLinkingRepository } from '@api/adapters/db/d1-task-linking-repository';
import { D1ActivationTokenRepository } from '@api/adapters/db/d1-activation-token-repository';
import { D1PasswordResetTokenRepository } from '@api/adapters/db/d1-password-reset-token-repository';
import { D1EmailChangeRepository } from '@api/adapters/db/d1-email-change-repository';
import { D1OAuthAccountRepository } from '@api/adapters/db/d1-oauth-account-repository';
import { D1ProgressRepository } from '@api/adapters/db/d1-progress-repository';
import { D1EnrollmentRepository } from '@api/adapters/db/d1-enrollment-repository';
import { D1UserGroupRepository } from '@api/adapters/db/d1-user-group-repository';
import { D1QuestRepository } from '@api/adapters/db/d1-quest-repository';
import { D1BadgeRepository } from '@api/adapters/db/d1-badge-repository';
import { D1GamificationRepository } from '@api/adapters/db/d1-gamification-repository';
import { D1MissionRepository } from '@api/adapters/db/d1-mission-repository';
import { D1MissionParticipationRepository } from '@api/adapters/db/d1-mission-participation-repository';
import { D1MissionEvidenceRepository } from '@api/adapters/db/d1-mission-evidence-repository';
import { D1CommentRepository } from '@api/adapters/db/d1-comment-repository';
import { D1NoteRepository } from '@api/adapters/db/d1-note-repository';
import { D1SubmissionRepository } from '@api/adapters/db/d1-submission-repository';
import { D1JobRunRepository } from '@api/adapters/db/d1-job-run-repository';
import { D1BillingRepository } from '@api/adapters/db/d1-billing-repository';
import { D1EventChargeRepository } from '@api/adapters/db/d1-event-charge-repository';
import { D1GatewayRepository } from '@api/adapters/db/d1-gateway-repository';
import { D1EventRepository } from '@api/adapters/db/d1-event-repository';
import { D1StorageReferenceRepository } from '@api/adapters/db/d1-storage-reference-repository';
import { R2StorageAdapter } from '@api/adapters/storage/r2-storage-adapter';
import { KvRateLimiter } from '@api/adapters/rate-limit/kv-rate-limiter';
import { ConsoleMailAdapter } from '@api/adapters/mail/console-mail-adapter';
import { ResendMailAdapter } from '@api/adapters/mail/resend-mail-adapter';
import { XpEngine } from '@arenaquest/shared/domain/gamification/xp-engine';
import { StreakEngine } from '@arenaquest/shared/domain/gamification/streak-engine';
import { QuestEvaluator } from '@arenaquest/shared/domain/gamification/quest-evaluator';
import { BadgeEngine } from '@arenaquest/shared/domain/gamification/badge-engine';
import {
  MissionEvaluator,
  isMissionStaff,
  type MissionContextResolver,
} from '@arenaquest/shared/domain/gamification/mission-evaluator';
import { Entities } from '@arenaquest/shared/types/entities';
import { AuthService } from '@api/core/auth/auth-service';
import {
  parseSubmissionConfig,
  type SubmissionConfigResult,
  type SubmissionEnv,
} from '@api/core/submissions/config';
import type { PaymentsConfigResult, PaymentsEnv } from '@api/core/payments/config';
import {
  buildPaymentsWiring,
  PRODUCTION_GATEWAY_FACTORIES,
  type GatewayRegistry,
  type PaymentGatewayFactoryMap,
} from '@api/core/payments/gateway-registry';
import { GatewayService } from '@api/core/payments/gateway-service';
import { BillingService, statementPayLink } from '@api/core/billing/billing-service';
import { AccountingService } from '@api/core/billing/accounting-service';
import { EventChargeService } from '@api/core/billing/event-charge-service';
import { buildRegistrationMailHandler } from '@api/core/registration/registration-mail-handler';
import { PasswordController } from '@api/controllers/password.controller';
import { AccountController } from '@api/controllers/account.controller';
import { ProfileController } from '@api/controllers/profile.controller';
import { GoogleOAuthController } from '@api/controllers/google-oauth.controller';
import { RegisterController } from '@api/controllers/register.controller';
import { ActivateController } from '@api/controllers/activate.controller';
import { parseCookieSameSite } from '@api/routes/auth/login';
import type {
  IAuthAdapter,
  IRateLimiter,
  IRefreshTokenRepository,
  IUserRepository,
  IUserProfileRepository,
  ITopicNodeRepository,
  ITagRepository,
  IMediaRepository,
  IStorageAdapter,
  IStorageReferenceRepository,
  ITaskRepository,
  ITaskStageRepository,
  ITaskLinkingRepository,
  IProgressRepository,
  IEnrollmentRepository,
  IUserGroupRepository,
  IQuestRepository,
  IBadgeRepository,
  IGamificationRepository,
  ICommentRepository,
  INoteRepository,
  ISubmissionRepository,
  IMissionRepository,
  IMissionParticipationRepository,
  IMissionEvidenceRepository,
  IActivationTokenRepository,
  IPasswordResetTokenRepository,
  IOAuthAccountRepository,
  IMailer,
  IBillingRepository,
  IEventChargeRepository,
  IGatewayRepository,
  IEventRepository,
  IJobRunRepository,
} from '@arenaquest/shared/ports';

// ---------------------------------------------------------------------------
// Bounded-context group interfaces
// ---------------------------------------------------------------------------

export interface IdentityContext {
  users: IUserRepository;
  /** Phone, marks, bio and photo columns of a user (RFC 0031 §4). */
  userProfiles: IUserProfileRepository;
  tokens: IRefreshTokenRepository;
  activationTokens: IActivationTokenRepository;
  passwordResetTokens: IPasswordResetTokenRepository;
  oauthAccounts: IOAuthAccountRepository;
  authService: AuthService;
  userGroups: IUserGroupRepository;
}

export interface ContentContext {
  topics: ITopicNodeRepository;
  tags: ITagRepository;
  media: IMediaRepository;
  storage: IStorageAdapter;
  /**
   * Read-only resolution of bucket keys to their owning rows (RFC 0018 §3),
   * read by the admin storage browser.
   */
  storageReferences: IStorageReferenceRepository;
}

export interface EngagementContext {
  taskRepo: ITaskRepository;
  taskStages: ITaskStageRepository;
  taskLinks: ITaskLinkingRepository;
  commentRepo: ICommentRepository;
  /** Student notes (RFC 0016). */
  noteRepo: INoteRepository;
  /** Student submissions (RFC 0020). */
  submissionRepo: ISubmissionRepository;
  /**
   * The parsed `SUBMISSIONS_*` vars — the parse *result*, not a config, so a
   * malformed var surfaces as `500 SUBMISSION_CONFIG_INVALID` on the submission
   * routes instead of failing every request at container build time.
   */
  submissionConfig: SubmissionConfigResult;
  /** Per-user presign budget (`rl:submissions:`, 30 per hour). */
  submissionRateLimiter: IRateLimiter;
}

export interface ProgressContext {
  progressRepo: IProgressRepository;
  enrollmentRepo: IEnrollmentRepository;
}

export interface GamificationContext {
  questRepo: IQuestRepository;
  badgeRepo: IBadgeRepository;
  gamificationRepo: IGamificationRepository;
  missionRepo: IMissionRepository;
  /** Mission enrollments, per-step progress and captured evidence (RFC 0022). */
  missionParticipationRepo: IMissionParticipationRepository;
  /** Set-based evidence counting over the source tables (RFC 0022 §3.4). */
  missionEvidenceRepo: IMissionEvidenceRepository;
  xpEngine?: XpEngine;
  streakEngine?: StreakEngine;
  questEvaluator?: QuestEvaluator;
  badgeEngine?: BadgeEngine;
  /** Requirement-based missions (RFC 0022 §3): behind the hooks, the manual check and the reconciliation. */
  missionEvaluator?: MissionEvaluator;
}

/**
 * Billing (RFC 0013 §4). Built per request like every other group — Workers
 * share no memory between requests, so no instance may reach module scope.
 */
export interface BillingContext {
  billingRepo: IBillingRepository;
  billingService: BillingService;
  /** Read-only reporting over the same repository (RFC 0013 §5). */
  accountingService: AccountingService;
  /**
   * The extras rail's ledger (RFC 0015 §3): a sibling of `billingRepo`, never
   * merged into it — the two ledgers share rules, not rows.
   */
  eventChargeRepo: IEventChargeRepository;
  /** The extras rail's write rules (RFC 0015 §3), over `eventChargeRepo`. */
  eventChargeService: EventChargeService;
}

/**
 * Events board (RFC 0014 §6). Its own group because the board is a bounded
 * context of its own: an event is an announcement, and nothing here reads or
 * writes an enrollment, a topic or a grant of content access.
 */
export interface EventsContext {
  eventRepo: IEventRepository;
  /**
   * The same R2 adapter the content group holds, exposed here because the
   * flyer redirect mints its presigned GET through it. The bucket is never made
   * world-readable and the bytes are never proxied.
   */
  storage: IStorageAdapter;
  /**
   * Identity probes for the admin surface (Task 04).
   *
   * An audience grant names a user or a group, and the join tables carry
   * foreign keys: these two exist so that `PUT /{id}/audience` can refuse an
   * unknown id with a `422` instead of letting D1 surface it as a `500`. They
   * are the *same instances* the identity group holds — a second copy of a
   * per-request adapter, not a second adapter.
   */
  users: IUserRepository;
  userGroups: IUserGroupRepository;
}

export interface InfraContext {
  auth: IAuthAdapter;
  mailer: IMailer;
  rateLimiters: {
    login: IRateLimiter;
    register: IRateLimiter;
    activate: IRateLimiter;
    forgotPassword: IRateLimiter;
    /** The e-mail change confirmation (RFC 0031 §8), keyed on `CF-Connecting-IP`: `activate`'s budget. */
    confirmEmailChange: IRateLimiter;
    /** The anonymous events board, keyed on `CF-Connecting-IP`. */
    events: IRateLimiter;
    /** The payment webhook (RFC 0026 §4), keyed on `CF-Connecting-IP`: 120 a minute. */
    webhooks: IRateLimiter;
    /**
     * Checkout creation (RFC 0026 §3), keyed on the student's user id: 10 an
     * hour. The same instance `GatewayService.createCheckout` draws on.
     */
    checkouts: IRateLimiter;
  };
  cors: {
    allowedOrigins?: string;
    strict: boolean;
  };
  cookies: {
    sameSite: 'Strict' | 'Lax' | 'None';
  };
  /**
   * The `job_runs` ledger (RFC 0025 section 3.1): one row per billing run and
   * per submissions sweep, cron or manual. Infra rather than billing because
   * it records every job, and nothing in it is a billing rule.
   */
  jobRuns: IJobRunRepository;
}

/** Payment gateway (RFC 0026 section 9). */
export interface PaymentsContext {
  /**
   * The checked `PAYMENTS_PROVIDERS` / `PAYMENTS_KEY_MODE` — the *result*, not a
   * config, so a bad list surfaces as `500 PAYMENTS_CONFIG_INVALID` on the
   * payment routes instead of failing every request at container build time.
   * The declared key mode is already validated (it is never inferred from a key).
   */
  config: PaymentsConfigResult;
  /** The adapters bound for this label and environment; empty under `none` and under an invalid list. */
  gateways: GatewayRegistry;
  /** `gateway_checkouts` and `gateway_events`; built per request like every adapter. */
  gatewayRepo: IGatewayRepository;
  /** The collection path: a verified provider event in, ledger rows out (RFC 0026 §4, §5). */
  gatewayService: GatewayService;
}

/** What a caller may replace when building the container. */
export interface BuildContainerOptions {
  /**
   * The payment adapters this Worker can build. Defaults to the production
   * map; a test passes its own to bind stub adapters under real provider names.
   */
  paymentGatewayFactories?: PaymentGatewayFactoryMap;
}

export interface ControllersContext {
  passwordController: PasswordController;
  accountController: AccountController;
  profileController: ProfileController;
  googleOAuthController: GoogleOAuthController;
  registerController: RegisterController;
  activateController: ActivateController;
}

export interface AppContainer {
  identity: IdentityContext;
  content: ContentContext;
  engagement: EngagementContext;
  progress: ProgressContext;
  gamification: GamificationContext;
  billing: BillingContext;
  events: EventsContext;
  payments: PaymentsContext;
  infra: InfraContext;
  controllers: ControllersContext;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * The user and media facts the mission evaluator needs (RFC 0022 §3.1, §5),
 * answered through the existing identity, enrollment and media ports. Only an
 * active user takes part. The identity port has no "groups of a user" read, so
 * group membership is derived from the group listing; the evaluator memoises
 * the context per signal and asks for it only while the user has no enrollment
 * in a candidate mission.
 */
function buildMissionContextResolver(
  users: IUserRepository,
  userGroups: IUserGroupRepository,
  enrollmentRepo: IEnrollmentRepository,
  media: IMediaRepository,
): MissionContextResolver {
  return {
    async getUserContext(userId) {
      const user = await users.findById(userId);
      if (!user || user.status !== Entities.Config.UserStatus.ACTIVE) return null;
      const [groups, accessibleTopicIds] = await Promise.all([
        userGroups.listAll(),
        enrollmentRepo.getEffectiveAccessTopicIds(userId),
      ]);
      const members = await Promise.all(groups.map((group) => userGroups.listMembers(group.id)));
      const groupIds = groups
        .filter((_, i) => members[i].some((member) => member.userId === userId))
        .map((group) => group.id);
      return { isStaff: isMissionStaff(user.roles.map((role) => role.name)), groupIds, accessibleTopicIds };
    },
    async isReadyVideoOfTopic(topicId, mediaId) {
      const row = await media.findById(mediaId);
      return (
        row !== null &&
        row.topicNodeId === topicId &&
        row.status === Entities.Config.MediaStatus.READY &&
        row.type.startsWith('video/')
      );
    },
  };
}

export function buildContainer(env: Env, options: BuildContainerOptions = {}): AppContainer {
  // Infra: auth adapter
  const auth = new JwtAuthAdapter({
    secret: env.JWT_SECRET,
    accessTokenExpiresInSeconds: 900, // 15 min
  });

  // Identity repos
  const users = new D1UserRepository(env.DB);
  const userProfiles = new D1UserProfileRepository(env.DB);
  const tokens = new D1RefreshTokenRepository(env.DB);
  const activationTokens = new D1ActivationTokenRepository(env.DB, users);
  const passwordResetTokens = new D1PasswordResetTokenRepository(env.DB);
  const emailChangeRequests = new D1EmailChangeRepository(env.DB);
  const oauthAccounts = new D1OAuthAccountRepository(env.DB);
  const authService = new AuthService(auth, users, tokens);

  // Content repos
  const topics = new D1TopicNodeRepository(env.DB);
  const tags = new D1TagRepository(env.DB);
  const media = new D1MediaRepository(env.DB);
  const storage = new R2StorageAdapter({
    bucket: env.R2,
    s3Endpoint: env.R2_S3_ENDPOINT,
    bucketName: env.R2_BUCKET_NAME,
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    publicBase: env.R2_PUBLIC_BASE || undefined,
  });
  const storageReferences = new D1StorageReferenceRepository(env.DB);

  // Engagement repos
  const taskRepo = new D1TaskRepository(env.DB);
  const taskStages = new D1TaskStageRepository(env.DB);
  const taskLinks = new D1TaskLinkingRepository(env.DB);
  const commentRepo = new D1CommentRepository(env.DB);
  const noteRepo = new D1NoteRepository(env.DB);
  const submissionRepo = new D1SubmissionRepository(env.DB);
  // The vars are optional per environment, so the generated `Env` may not
  // declare them; read them structurally, as GAMIFICATION_ENABLED is below.
  const submissionConfig = parseSubmissionConfig(env as unknown as SubmissionEnv);

  // Identity: user groups
  const userGroups = new D1UserGroupRepository(env.DB);

  // Progress repos
  const progressRepo = new D1ProgressRepository(env.DB);
  const enrollmentRepo = new D1EnrollmentRepository(env.DB);

  // Gamification repos + engines
  const gamificationRepo = new D1GamificationRepository(env.DB);
  const questRepo = new D1QuestRepository(env.DB);
  const badgeRepo = new D1BadgeRepository(env.DB);
  const missionRepo = new D1MissionRepository(env.DB);
  const missionParticipationRepo = new D1MissionParticipationRepository(env.DB);
  const missionEvidenceRepo = new D1MissionEvidenceRepository(env.DB);

  const xpEngine = new XpEngine(
    gamificationRepo,
    (env as unknown as Record<string, string>)['GAMIFICATION_ENABLED'] !== 'false',
  );
  const streakEngine = new StreakEngine(
    gamificationRepo,
    (userId) => users.findById(userId).then(u => u?.timezone ?? null),
  );
  const questEvaluator = new QuestEvaluator(questRepo, missionRepo, xpEngine);
  const badgeEngine = new BadgeEngine(badgeRepo, gamificationRepo, missionRepo, xpEngine);
  const missionEvaluator = new MissionEvaluator(
    missionRepo,
    missionParticipationRepo,
    missionEvidenceRepo,
    badgeRepo,
    xpEngine,
    streakEngine,
    buildMissionContextResolver(users, userGroups, enrollmentRepo, media),
    // A malformed SUBMISSIONS_* var already fails every submission route; a
    // `shared_only` step then simply counts nothing.
    { sharingEnabled: submissionConfig.ok ? submissionConfig.config.sharingEnabled : false },
  );

  // Payment gateway (RFC 0026 §8.1): the provider list, checked, and the
  // adapters it binds. Never throws — a bad list is a recorded state.
  const payments = buildPaymentsWiring(
    env as unknown as PaymentsEnv,
    options.paymentGatewayFactories ?? PRODUCTION_GATEWAY_FACTORIES,
  );

  // Billing repo + service
  const billingRepo = new D1BillingRepository(env.DB);
  // Extras rail (RFC 0015). Per request like every adapter, next to its sibling.
  const eventChargeRepo = new D1EventChargeRepository(env.DB);
  // The probe is the only thing billing asks identity: `setHold` refuses an
  // unknown student with a 404 rather than letting the hold table's foreign key
  // surface as a 500.
  const userExists = (userId: string) => users.findById(userId).then((user) => user !== null);
  // The reminders gain a link to the statement page only when the label's pay
  // options settle the receivable's currency (RFC 0026 §7) — configuration,
  // never a provider call; an invalid list is an empty registry, so no link.
  const billingService = new BillingService(
    billingRepo,
    userExists,
    eventChargeRepo,
    statementPayLink(() => payments.gateways.payOptions, env.WEB_BASE_URL || 'http://localhost:3000'),
  );
  // Events repo (RFC 0014). The audience rule lives inside it and nowhere else.
  const eventRepo = new D1EventRepository(env.DB);

  // The statement 404s an unknown student, which is all billing needs from
  // identity — a probe rather than the repository, as `StreakEngine` does. The
  // extras ledger and the event titles are read-only inputs (RFC 0015 §7).
  // The gateway's own two tables (checkouts and webhook events) — never money.
  const gatewayRepo: IGatewayRepository = new D1GatewayRepository(env.DB);

  // The statement also reads the label's pay options and each open
  // receivable's live checkout (RFC 0026 §7) — configuration and the database,
  // never a provider.
  const accountingService = new AccountingService(billingRepo, userExists, eventChargeRepo, eventRepo, {
    payOptions: () => payments.gateways.payOptions,
    findOpenCheckout: (kind, id) => gatewayRepo.findOpenCheckout(kind, id),
  });

  // Extras rail service. It reads the event and its audience grants through
  // their ports, and the active currency through the billing port; it writes
  // only to its own ledger.
  const eventChargeService = new EventChargeService(eventChargeRepo, eventRepo, userGroups, billingRepo);

  // Checkout creation (RFC 0026 §3 step 7): keyed by the student's id, 10 an
  // hour. It counts sessions opened at a provider — handing back an open
  // checkout is free — so a create-and-abandon loop is what it stops.
  const checkoutsLimiter = new KvRateLimiter(env.RATE_LIMIT_KV, {
    windowMs: 60 * 60_000,
    maxAttempts: 10,
    lockoutMs: 60 * 60_000,
    prefix: 'rl:checkouts:',
  });

  const gatewayService = new GatewayService({
    gateways: payments.gateways,
    gatewayRepo,
    billing: billingService,
    charges: eventChargeService,
    checkout: {
      config: payments.config,
      registry: payments.gateways,
      // `findById` hides the system actor, so nothing is ever charged "to" it.
      payer: async (userId) => {
        const user = await users.findById(userId);
        return user ? { id: user.id, name: user.name, email: user.email } : null;
      },
      webBaseUrl: env.WEB_BASE_URL || 'http://localhost:3000',
      limiter: checkoutsLimiter,
    },
  });

  // Infra: job runs
  const jobRuns = new D1JobRunRepository(env.DB);

  // Infra: mail
  const mailer: IMailer = env.MAIL_DRIVER === 'resend'
    ? new ResendMailAdapter({ apiKey: env.RESEND_API_KEY, from: env.MAIL_FROM })
    : new ConsoleMailAdapter();

  // Infra: rate limiters
  const loginLimiter = new KvRateLimiter(env.RATE_LIMIT_KV);
  const registerLimiter = new KvRateLimiter(env.RATE_LIMIT_KV, {
    windowMs: 15 * 60_000,
    maxAttempts: 5,
    lockoutMs: 15 * 60_000,
    prefix: 'rl:register:',
  });
  const activateLimiter = new KvRateLimiter(env.RATE_LIMIT_KV, {
    windowMs: 15 * 60_000,
    maxAttempts: 20,
    lockoutMs: 15 * 60_000,
    prefix: 'rl:activate:',
  });
  const forgotPasswordLimiter = new KvRateLimiter(env.RATE_LIMIT_KV, {
    windowMs: 60 * 60_000,
    maxAttempts: 3,
    lockoutMs: 60 * 60_000,
    prefix: 'rl:forgot:',
  });
  // The events board is the one surface reachable without an account, so its
  // budget is per IP rather than per credential: 60 requests a minute, which a
  // reader browsing the board never approaches and a scraper hits immediately.
  // Its own prefix keeps it from sharing a bucket with a login attempt.
  const eventsLimiter = new KvRateLimiter(env.RATE_LIMIT_KV, {
    windowMs: 60_000,
    maxAttempts: 60,
    lockoutMs: 60_000,
    prefix: 'rl:events:',
  });

  // The payment webhook (RFC 0026 §4) is anonymous and must reject: its budget
  // bounds the CPU spent on signature checks, it does not authenticate.
  // Providers burst on retry storms, hence twice the events board's rate.
  const webhooksLimiter = new KvRateLimiter(env.RATE_LIMIT_KV, {
    windowMs: 60_000,
    maxAttempts: 120,
    lockoutMs: 60_000,
    prefix: 'rl:webhooks:',
  });

  // Student submissions (RFC 0020 §10): keyed by user id, presign only. It
  // bounds upload/delete churn, which a quota — a level, not a rate — does not.
  const submissionRateLimiter = new KvRateLimiter(env.RATE_LIMIT_KV, {
    windowMs: 60 * 60_000,
    maxAttempts: 30,
    lockoutMs: 60 * 60_000,
    prefix: 'rl:submissions:',
  });

  // Profile photo (RFC 0031 §6): keyed by user id, presign only.
  const avatarRateLimiter = new KvRateLimiter(env.RATE_LIMIT_KV, {
    windowMs: 60 * 60_000,
    maxAttempts: 10,
    lockoutMs: 60 * 60_000,
    prefix: 'rl:avatar:',
  });

  // E-mail change (RFC 0031 §8). The request is keyed by user id, 3 an hour;
  // the anonymous confirmation is keyed by IP with `activate`'s budget, under
  // its own prefix so the two routes never share a bucket.
  const emailChangeRateLimiter = new KvRateLimiter(env.RATE_LIMIT_KV, {
    windowMs: 60 * 60_000,
    maxAttempts: 3,
    lockoutMs: 60 * 60_000,
    prefix: 'rl:email-change:',
  });
  const confirmEmailChangeLimiter = new KvRateLimiter(env.RATE_LIMIT_KV, {
    windowMs: 15 * 60_000,
    maxAttempts: 20,
    lockoutMs: 15 * 60_000,
    prefix: 'rl:email-change-confirm:',
  });

  // Controllers
  const registrationEmitter = buildRegistrationMailHandler({
    users,
    tokens: activationTokens,
    mailer,
    duplicateNoticeStore: env.RATE_LIMIT_KV,
    webBaseUrl: env.WEB_BASE_URL || 'http://localhost:3000',
  });

  const passwordController = new PasswordController(
    auth,
    users,
    tokens,
    passwordResetTokens,
    mailer,
    env.WEB_BASE_URL || 'http://localhost:3000',
  );
  const accountController = new AccountController(auth, users, tokens);
  const profileController = new ProfileController(userProfiles, users, storage, avatarRateLimiter, {
    requests: emailChangeRequests,
    auth,
    refreshTokens: tokens,
    mailer,
    webBaseUrl: env.WEB_BASE_URL || 'http://localhost:3000',
    rateLimiter: emailChangeRateLimiter,
  });
  const googleOAuthController = new GoogleOAuthController(
    {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      redirectUri: env.GOOGLE_REDIRECT_URI,
      webBaseUrl: env.WEB_BASE_URL || 'http://localhost:3000',
    },
    env.RATE_LIMIT_KV,
    oauthAccounts,
    users,
    authService,
  );
  const registerController = new RegisterController(users, auth, registrationEmitter);
  const activateController = new ActivateController(activationTokens);

  return {
    identity: { users, userProfiles, tokens, activationTokens, passwordResetTokens, oauthAccounts, authService, userGroups },
    content: { topics, tags, media, storage, storageReferences },
    engagement: {
      taskRepo,
      taskStages,
      taskLinks,
      commentRepo,
      noteRepo,
      submissionRepo,
      submissionConfig,
      submissionRateLimiter,
    },
    progress: { progressRepo, enrollmentRepo },
    gamification: {
      questRepo,
      badgeRepo,
      gamificationRepo,
      missionRepo,
      missionParticipationRepo,
      missionEvidenceRepo,
      xpEngine,
      streakEngine,
      questEvaluator,
      badgeEngine,
      missionEvaluator,
    },
    billing: { billingRepo, billingService, accountingService, eventChargeRepo, eventChargeService },
    events: { eventRepo, storage, users, userGroups },
    payments: { config: payments.config, gateways: payments.gateways, gatewayRepo, gatewayService },
    infra: {
      auth,
      mailer,
      rateLimiters: { login: loginLimiter, register: registerLimiter, activate: activateLimiter, forgotPassword: forgotPasswordLimiter, confirmEmailChange: confirmEmailChangeLimiter, events: eventsLimiter, webhooks: webhooksLimiter, checkouts: checkoutsLimiter },
      cors: {
        allowedOrigins: env.ALLOWED_ORIGINS,
        // Enforce strict validation when ALLOWED_ORIGINS is configured; fall
        // back gracefully to localhost when the variable is absent (local dev).
        strict: env.ALLOWED_ORIGINS !== undefined && env.ALLOWED_ORIGINS.trim() !== '',
      },
      cookies: { sameSite: parseCookieSameSite(env.COOKIE_SAMESITE) },
      jobRuns,
    },
    controllers: { passwordController, accountController, profileController, googleOAuthController, registerController, activateController },
  };
}
