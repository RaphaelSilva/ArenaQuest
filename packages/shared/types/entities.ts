import type { RequirementKind } from '../domain/missions/requirements';
import type { ReceivableKind } from '../domain/billing/receivable';
import type { PaymentProviderName } from '../ports/i-payment-gateway';

export namespace Entities {

    export namespace Config {
        export enum UserStatus {
            ACTIVE = 'active',
            INACTIVE = 'inactive',
            PENDING = 'pending',
            BANNED = 'banned',
            /**
             * A machine actor, not a person (RFC 0026 R8): the `users` row that
             * satisfies `recorded_by` on ledger rows the payment gateway writes.
             * It is not `ACTIVE`, so it can never log in, and it holds no role.
             */
            SYSTEM = 'system',
        }

        export enum TopicNodeStatus {
            DRAFT = 'draft',
            PUBLISHED = 'published',
            ARCHIVED = 'archived',
        }

        export enum TaskStatus {
            DRAFT = 'draft',
            PUBLISHED = 'published',
            ARCHIVED = 'archived',
        }

        /** Controls which authenticated users can see a topic node. */
        export enum TopicVisibility {
            /** Any authenticated user can see this node. */
            PUBLIC = 'public',
            /** A grant (enrollment) is required; this is the production default. */
            RESTRICTED = 'restricted',
            /** Visible to admins and the node creator only. */
            PRIVATE = 'private',
        }

        /**
         * Publication lifecycle of an event. Constrained by the
         * `status IN ('draft','published','archived')` CHECK on `events`
         * (RFC 0014 section 1). Only `published` is ever readable outside the
         * admin surface.
         */
        export enum EventStatus {
            DRAFT = 'draft',
            PUBLISHED = 'published',
            ARCHIVED = 'archived',
        }

        /**
         * Who may see an event. Constrained by the
         * `audience IN ('public','members','restricted')` CHECK on `events`
         * (RFC 0014 section 1), and resolved server-side, never by the client.
         *
         * An audience grant is permission to see an *announcement*. It is not
         * an enrollment and must never be read as one.
         */
        export enum EventAudience {
            /**
             * Readable by the internet — genuinely **anonymous**, with no token
             * at all.
             *
             * This is deliberately stronger than {@link TopicVisibility.PUBLIC},
             * which means only "any authenticated user". The word was already
             * taken in this codebase with the weaker meaning, so the middle
             * level here is spelled `members` (RFC 0014, Current State 2).
             */
            PUBLIC = 'public',
            /** Any authenticated user — the level `TopicVisibility.PUBLIC` calls "public". */
            MEMBERS = 'members',
            /** Only the named groups and users; the safe default for a new event. */
            RESTRICTED = 'restricted',
        }

        export enum MediaStatus {
            PENDING = 'pending',
            READY = 'ready',
            DELETED = 'deleted',
        }

        /**
         * Lifecycle of a student submission (RFC 0020 §1, §8). Constrained by the
         * `status IN ('pending','ready','removed')` CHECK on `topic_submissions`.
         * `removed` is an admin tombstone: the object is gone, the row stays for its
         * author and the staff audit trail, outside every quota.
         */
        export enum SubmissionStatus {
            PENDING = 'pending',
            READY = 'ready',
            REMOVED = 'removed',
        }

        /**
         * Who may see a student-authored item: only its author and staff (`private`)
         * or also the topic's readers (`shared`). The vocabulary of RFC 0016 (notes)
         * and RFC 0020 (submissions); constrained by `visibility IN ('private','shared')`.
         *
         * Deliberately NOT {@link TopicVisibility} / {@link EventAudience}: those gate
         * content, this gates a student's own work. Student notes (RFC 0016) should
         * reuse this enum rather than declare a second `private | shared` pair.
         */
        export enum ShareVisibility {
            PRIVATE = 'private',
            SHARED = 'shared',
        }

        export enum ProgressStatus {
            NOT_STARTED = 'not_started',
            IN_PROGRESS = 'in_progress',
            COMPLETED = 'completed',
        }

        /**
         * Billing period length of a contract. Constrained by the
         * `cycle IN ('monthly','quarterly','yearly')` CHECK on `billing_plans`
         * and `subscriptions` (RFC 0013 section 1).
         */
        export enum BillingCycle {
            MONTHLY = 'monthly',
            QUARTERLY = 'quarterly',
            YEARLY = 'yearly',
        }

        /**
         * Lifecycle of a signed contract. Constrained by the
         * `status IN ('active','paused','cancelled','superseded')` CHECK on
         * `subscriptions`. `paused` suppresses future issuance only: invoices
         * already open keep their due dates and keep counting toward standing.
         */
        export enum ContractStatus {
            ACTIVE = 'active',
            PAUSED = 'paused',
            CANCELLED = 'cancelled',
            SUPERSEDED = 'superseded',
        }

        /**
         * Whether a contract carries the catalogue terms or individually
         * negotiated ones. Constrained by the
         * `terms_source IN ('standard','negotiated')` CHECK on `subscriptions`.
         */
        export enum ContractTermsSource {
            STANDARD = 'standard',
            NEGOTIATED = 'negotiated',
        }

        /**
         * Lifecycle of a charge. Constrained by the
         * `status IN ('open','paid','void')` CHECK on `invoices`. `paid` is a
         * cache of the balance sum, never an independent truth.
         */
        export enum InvoiceStatus {
            OPEN = 'open',
            PAID = 'paid',
            VOID = 'void',
        }

        /**
         * How money was received. Constrained by the
         * `method IN ('cash','pix','bank_transfer','card','gateway','other')`
         * CHECK on `payments`. `gateway` is reserved: SQLite cannot alter a
         * CHECK without rebuilding the table, so the value exists from day one
         * and no code in this milestone produces it (RFC 0013 #9).
         */
        export enum PaymentMethod {
            CASH = 'cash',
            PIX = 'pix',
            BANK_TRANSFER = 'bank_transfer',
            CARD = 'card',
            GATEWAY = 'gateway',
            OTHER = 'other',
        }

        /**
         * The derived label a billing report shows for a student. It is never
         * persisted: it is only ever the return value of `resolveStanding`
         * (RFC 0013 section 2).
         */
        export enum BillingStanding {
            GOOD = 'good',
            DUE = 'due',
            DELINQUENT = 'delinquent',
            EXEMPT = 'exempt',
        }

        /**
         * A signed, append-only override on a single invoice. Constrained by
         * the `kind IN ('discount','credit','waiver','surcharge')` CHECK on
         * `invoice_adjustments`. `surcharge` is reserved: every adjustment is
         * applied by hand and nothing in this system accrues a fee on its own.
         */
        export enum AdjustmentKind {
            DISCOUNT = 'discount',
            CREDIT = 'credit',
            WAIVER = 'waiver',
            SURCHARGE = 'surcharge',
        }

        /**
         * Lifecycle of an event charge (RFC 0015 section 1). Constrained by the
         * `status IN ('open','paid','void')` CHECK on `event_charges`. Like
         * `InvoiceStatus`, `paid` is a cache of the balance sum, never an
         * independent truth.
         */
        export enum ChargeStatus {
            OPEN = 'open',
            PAID = 'paid',
            VOID = 'void',
        }

        /**
         * Who may read a student's topic note (RFC 0016 section 3). Constrained by
         * the `visibility IN ('private','shared')` CHECK on `topic_notes`.
         *
         * "Private" means private *among students*: staff (admins and content
         * creators) can still read it, read-only.
         */
        export enum NoteVisibility {
            /** Only the author and the staff can read it; the default. */
            PRIVATE = 'private',
            /** Readable by every student who can read the topic. */
            SHARED = 'shared',
        }

        /**
         * The jobs whose executions `job_runs` records (RFC 0025 section 3.1).
         * Constrained by the `job IN (...)` CHECK on the table.
         */
        export enum JobName {
            /** The daily billing run (RFC 0013 section 6). */
            BILLING = 'billing',
            /** The abandoned-upload sweep (RFC 0020 section 9). */
            SWEEP_SUBMISSIONS = 'sweep_submissions',
            /** The hourly payment-gateway reconcile run (RFC 0026 section 6). */
            RECONCILE_PAYMENTS = 'reconcile_payments',
        }

        /** What started a job run. */
        export enum JobTrigger {
            /** The Worker's `scheduled()` handler. */
            CRON = 'cron',
            /** An admin, through an HTTP route. */
            MANUAL = 'manual',
        }

        /** Lifecycle of one job run: `running` is written before the job starts. */
        export enum JobRunStatus {
            RUNNING = 'running',
            OK = 'ok',
            FAILED = 'failed',
        }

        /**
         * Lifecycle of one attempt to collect a receivable through a provider's
         * hosted page (RFC 0026 section 2). Constrained by the
         * `status IN ('open','paid','expired','cancelled','failed','mismatch')`
         * CHECK on `gateway_checkouts`. A checkout is **not money**: `paid`
         * means a ledger row exists, and that row is the truth.
         */
        export enum CheckoutStatus {
            /** Live: at most one per receivable. */
            OPEN = 'open',
            /** A provider payment was confirmed and landed on the ledger. */
            PAID = 'paid',
            /** Its expiry passed with no confirmed payment. */
            EXPIRED = 'expired',
            /** Replaced because the student chose another provider. */
            CANCELLED = 'cancelled',
            /** The provider never opened a session for it. */
            FAILED = 'failed',
            /** The provider reported a payment that does not match it; nothing landed. */
            MISMATCH = 'mismatch',
        }

        /**
         * The current state of one provider event (RFC 0026 sections 2 and 4).
         * Constrained by the `outcome IN (...)` CHECK on `gateway_events`.
         * `received` and `failed` are **unsettled** — the event is processed
         * again; every other value is final.
         */
        export enum GatewayEventOutcome {
            /** Written before processing; an attempt is running or died. */
            RECEIVED = 'received',
            /** Put at least one row on the ledger. */
            APPLIED = 'applied',
            /** Everything it named was already on the ledger. */
            DUPLICATE = 'duplicate',
            /** Authentic, and nothing to do (an ignored kind, a pending payment). */
            IGNORED = 'ignored',
            /** The provider does not know the payment, or it names no checkout of ours. */
            ORPHAN = 'orphan',
            /** The payment's currency differs from the checkout's; nothing landed. */
            MISMATCH = 'mismatch',
            /** Our own failure; answered 503 so the provider redelivers. */
            FAILED = 'failed',
        }

    }

    export namespace Security {
        export interface Role {
            id: string;
            name: string;
            description: string;
            createdAt: Date;
        }
    }

    export namespace Identity {
        export interface User {
            id: string;
            name: string;
            email: string;
            status: Config.UserStatus;
            roles: Security.Role[];
            groups: UserGroup[];
            createdAt: Date;
            timezone: string;
        }

        /** The stored photo of a profile (RFC 0031 section 6): a storage key, never a URL. */
        export interface ProfileAvatar {
            key: string;
            type: string;
            sizeBytes: number;
        }

        /**
         * A user's profile (RFC 0031 section 4): what `user_profiles` holds.
         * `name` and `email` stay on {@link User}. A user who never wrote a
         * profile reads as the empty one — `phone: null`, both marks `false`,
         * `bio: ''`, `avatar: null`, `updatedAt: null`.
         */
        export interface Profile {
            userId: string;
            /** Digits only, 10 to 15, or `null`. */
            phone: string | null;
            /** Where the number answers. Always `false` without a phone. */
            phoneWhatsapp: boolean;
            phoneTelegram: boolean;
            /** Markdown source, sanitised, at most `PROFILE_BIO_MAX` characters. */
            bio: string;
            avatar: ProfileAvatar | null;
            /** Last write, as stored; `null` when the profile was never written. */
            updatedAt: string | null;
        }

        export interface UserGroup {
            id: string;
            name: string;
            description: string;
            users: User[];
            roles: Security.Role[];
            createdAt: Date;
        }

        export interface EnrollmentUser {
            id: string;
            user: User;
            topicNode: Content.TopicNode;
            grantedAt: Date;
            grantedBy: User;
        }

        export interface EnrollmentUserGroup {
            id: string;
            userGroup: UserGroup;
            topicNode: Content.TopicNode;
            grantedAt: Date;
            grantedBy: User;
        }
    }

    export namespace Content {

        export interface Media {
            id: string;
            topicNodeId: string;
            /** Resolved by the storage adapter at the route layer; empty string when returned by the repository. */
            url: string;
            type: string;
            storageKey: string;
            sizeBytes: number;
            originalName: string;
            uploadedById: string;
            status: Config.MediaStatus;
            /** Admin-given display title; `null` means "fall back to the file name". */
            title: string | null;
            /** Position within the topic's media list. Positions may repeat or leave gaps; listings break ties by creation time, then id. */
            sortOrder: number;
            /** Playback length in whole seconds, as reported by the uploader; `null` when unknown. */
            durationSeconds: number | null;
            createdAt: Date;
            updatedAt: Date;
        }

        export interface Tag {
            id: string;
            name: string;
            slug: string;
        }

        export interface TopicNode {
            id: string;
            parentId: TopicNode;
            title: string;
            content: string;
            status: Config.TopicNodeStatus;
            media: Media[];
            tags: Tag[];
            order: number;
            estimatedMinutes: number;
            prerequisiteIds: string[];
            mediaCount?: {
                video: number;
                audio: number;
                pdf: number;
                total: number;
            };
        }

    }

    /**
     * Events board (RFC 0014). An event is an **announcement**, not a product:
     * it has no price, no invoice and no enrollment, and seeing one grants no
     * content access.
     */
    export namespace Events {

        /**
         * Upload state of the event flyer. `none` is a row that never had one;
         * `pending` is presigned but not yet confirmed; only `ready` is served.
         */
        export type EventFlyerStatus = 'none' | 'pending' | 'ready';

        /**
         * A flyer is exactly one image owned by one event, so it lives in
         * columns on the event rather than in `Content.Media` — which is bound
         * to a topic node by construction (RFC 0014 section 3).
         */
        export interface EventFlyer {
            status: EventFlyerStatus;
            /** Storage key, or null while the status is `none`. */
            key: string | null;
            /** Content type of the stored object, always an image type. */
            type: string | null;
            sizeBytes: number | null;
            /** Original file name, kept for display only. */
            name: string | null;
        }

        /**
         * The resolved WhatsApp call-to-action for one event, or `null` when the
         * event's stored number is empty — there is no runtime tenant fallback
         * (RFC 0014, decision of 2026-09-22).
         */
        export interface EventContact {
            /** Normalised digits, ready for `wa.me` — see `domain/contact/whatsapp`. */
            number: string;
            /** Pre-filled first message; composed from the title when unset. */
            message: string;
            /** Button text; the dictionary default when unset. */
            label: string;
        }

        /** Who a `restricted` event is addressed to. Whole-set, never additive. */
        export interface EventAudienceGrants {
            groupIds: string[];
            userIds: string[];
        }

        export interface Event {
            id: string;
            /** Stable, unique, URL-facing identity; the public page is keyed on it. */
            slug: string;
            title: string;
            /** Plain text blurb for the list card. */
            summary: string;
            /** Markdown, sanitised with `sanitizeMarkdown` on write. */
            content: string;
            location: string;
            /** UTC instant; orders the board. */
            startsAt: Date;
            /** Nullable by design: an event may be open-ended. */
            endsAt: Date | null;
            /**
             * IANA zone the event is rendered in. Stored beside the instant
             * because an anonymous reader carries no `users.timezone`.
             */
            timezone: string;
            status: Config.EventStatus;
            audience: Config.EventAudience;
            flyer: EventFlyer;
            /** Normalised digits, or '' when this event has no own number. */
            whatsappNumber: string;
            /** null composes the message from the title at read time. */
            whatsappMessage: string | null;
            /** '' falls back to the dictionary default. */
            contactLabel: string;
            /** Id of the user who created the event. */
            createdBy: string;
            createdAt: Date;
            updatedAt: Date;
        }

    }

    export namespace Engagement {

        export interface Task {
            id: string;
            title: string;
            description: string;
            status: Config.TaskStatus;
            createdBy: string;
            createdAt: Date;
            updatedAt: Date;
            stages: TaskStage[];
            linkedTopic: Content.TopicNode[];
        }

        export interface TaskStage {
            id: string;
            task: Engagement.Task;
            linkedTopic: Content.TopicNode[];
            label: string;
            order: number;
            createdAt: Date;
        }

        /**
         * A student's note on one topic (RFC 0016 section 2) — at most one per
         * `(topicNodeId, authorId)`.
         *
         * `revision` is the concurrency token: it increments on every write, by
         * anyone (including a staff force-unshare), and a save names the revision
         * it was based on. `updatedAt` is for display only.
         */
        export interface Note {
            id: string;
            topicNodeId: string;
            authorId: string;
            authorName: string;
            /** Sanitised Markdown, 1…`NOTE_BODY_MAX` characters. */
            body: string;
            visibility: Config.NoteVisibility;
            revision: number;
            /** Last time the note became shared; `null` if it never was. */
            sharedAt: string | null;
            /** `true` while a staff force-unshare blocks re-sharing. */
            moderated: boolean;
            createdAt: string;
            updatedAt: string;
        }

        /**
         * A student's demonstration on a topic (RFC 0020): one file plus title and
         * description. Lives in `topic_submissions`, never in `media`, so no course
         * reader can surface it. The storage key is deliberately absent — it is never
         * shown to anyone; URLs are signed at the route layer.
         */
        export interface Submission {
            id: string;
            topicNodeId: string;
            authorId: string;
            /** Display name joined from `users.name`. */
            authorName: string;
            /** 1…SUBMISSION_TITLE_MAX characters. */
            title: string;
            /** Sanitised Markdown, ≤ SUBMISSION_DESCRIPTION_MAX; '' when empty or removed. */
            description: string;
            originalName: string;
            /** One of SUBMISSION_MEDIA_TYPES. */
            contentType: string;
            /** Declared at presign, verified at finalize. */
            sizeBytes: number;
            status: Config.SubmissionStatus;
            visibility: Config.ShareVisibility;
            /** ISO-8601; null while private. */
            sharedAt: string | null;
            /** True while a staff force-unshare blocks re-sharing. */
            moderated: boolean;
            /** ISO-8601; null unless status is `removed`. */
            removedAt: string | null;
            createdAt: string;
            updatedAt: string;
        }

    }

    export namespace Progress {

        export interface TopicProgress {
            id: string;
            user: Identity.User;
            topicNode: Content.TopicNode;
            status: Config.ProgressStatus;
            completedAt: Date;
            createdAt: Date;
            updatedAt: Date;
        }

        export interface TaskProgress {
            id: string;
            user: Identity.User;
            task: Engagement.Task;
            currentStage: Engagement.TaskStage;
            status: Config.ProgressStatus;
            completedAt: Date;
            updatedAt: Date;
            createdAt: Date;
        }
    }

    export namespace OAuth {
        export interface OAuthAccount {
            provider: string;
            providerUserId: string;
            userId: string;
            email: string;
            createdAt: Date;
        }
    }

    export namespace Gamification {
        export interface XpEvent {
            id: string;
            userId: string;
            sourceKind: string;
            sourceId: string | null;
            points: number;
            idempotencyKey: string;
            earnedAt: Date;
        }

        export interface UserXp {
            userId: string;
            totalXp: number;
            updatedAt: Date;
        }

        export interface UserStreak {
            userId: string;
            currentStreak: number;
            longestStreak: number;
            lastActivityDate: string | null;
            updatedAt: Date;
        }

        export interface LevelDefinition {
            level: number;
            rankTitle: string;
            minXp: number;
            maxXp: number | null;
        }

        export interface Badge {
            id: string;
            slug: string;
            name: string;
            iconEmoji: string;
            description: string;
            xpReward: number;
            ruleKind: string;
            ruleParams: string;
            active: boolean;
            createdAt: string;
            updatedAt: string;
        }

        export interface QuestDefinition {
            id: string;
            kind: 'daily' | 'weekly';
            title: string;
            description: string;
            predicateKind: string;
            predicateParams: string; // Raw JSON from DB
            xpReward: number;
            active: boolean;
            createdAt: Date;
            updatedAt: Date;
        }

        export interface Mission {
            id: string;
            title: string;
            description: string;
            startAt: string;
            endAt: string;
            /** @deprecated legacy M7 predicate; new missions store 'requirements' / '{}' */
            predicateKind: string;
            /** @deprecated legacy M7 predicate; new missions store 'requirements' / '{}' */
            predicateParams: string;
            xpReward: number;
            badgeId: string | null;
            active: boolean;
            /** `parallel`: every step open at once; `sequential`: step N opens when N-1 completes (RFC 0022). */
            mode: 'parallel' | 'sequential';
            /** Who takes part: implicit (`auto`), by Join (`open`) or by audience (`assigned`). */
            enrollmentMode: 'auto' | 'open' | 'assigned';
            createdAt: Date;
            updatedAt: Date;
        }

        /** One ordered step of a mission (RFC 0022 §1). Instants are ISO/SQLite strings. */
        export interface MissionRequirement {
            id: string;
            missionId: string;
            /** 1-based order inside the mission. */
            position: number;
            kind: RequirementKind;
            title: string;
            /** Target topic for the three topic kinds; null otherwise. */
            topicId: string | null;
            /** Target event for `event_participation`; null otherwise. */
            eventId: string | null;
            /** Params of `kind`, already parsed by `parseRequirementParams` in the adapter. */
            params: unknown;
            xpReward: number;
            createdAt: string;
            updatedAt: string;
        }

        /** Who takes part in a mission; `countsFrom` is the user's evidence floor. */
        export interface MissionEnrollment {
            missionId: string;
            userId: string;
            source: 'auto' | 'self' | 'admin';
            joinedAt: string;
            countsFrom: string;
            /** Set by Leave or by an audience removal; null while active. */
            leftAt: string | null;
        }

        /** Per-step progress of one user. `completedAt` is write-once. */
        export interface MissionRequirementProgress {
            requirementId: string;
            userId: string;
            missionId: string;
            currentCount: number;
            targetCount: number;
            /** `manual_check`: when the student ticked the step. */
            checkedAt: string | null;
            /** Evidence instant of the target-th qualifying item, never the evaluation clock. */
            completedAt: string | null;
            completedBy: 'hook' | 'reconcile' | null;
            /** Wall clock at which `completedAt` was written. */
            recordedAt: string | null;
            updatedAt: string;
        }
    }

    /**
     * Student billing, contracts and receivables (RFC 0013).
     *
     * Money is always an integer count of a currency's minor unit
     * (`amountMinor`); how many minor units make a whole is `Currency.exponent`
     * — 2 for BRL, 0 for JPY, 8 for BTC — so no amount here is meaningful
     * without the currency row it points at.
     *
     * No entity in this namespace carries a standing field. Standing is derived
     * on every read by `resolveStanding` and never stored, because a stored flag
     * goes stale at midnight when nothing is running.
     */
    /**
     * Operations (RFC 0025 section 3). Records *about* the system rather than
     * about a student or a topic; nothing here is read by a non-admin surface.
     */
    export namespace Ops {
        /** One execution of a scheduled or manually triggered job. */
        export interface JobRun {
            id: string;
            job: Config.JobName;
            trigger: Config.JobTrigger;
            status: Config.JobRunStatus;
            /** The admin behind a manual run; `null` for the cron. */
            actorId: string | null;
            /** ISO timestamp. */
            startedAt: string;
            /** ISO timestamp; `null` while `running`. */
            finishedAt: string | null;
            durationMs: number | null;
            /** Integer counts only - never ids, names, amounts or payloads. */
            summary: Record<string, number> | null;
            /** A message truncated to 1024 characters; `null` unless `failed`. */
            error: string | null;
        }
    }

    export namespace Billing {
        /** Reference data. `exponent` is how many minor units make one whole. */
        export interface Currency {
            code: string;
            exponent: number;
            symbol: string;
            name: string;
            /** Exactly one currency is active per tenant. */
            active: boolean;
        }

        /**
         * The shelf: what a student can be sold. Freely editable, because a
         * subscription snapshots its terms at signature and never reads them
         * again.
         */
        export interface BillingPlan {
            id: string;
            name: string;
            description: string;
            amountMinor: number;
            currency: string;
            cycle: Config.BillingCycle;
            graceDays: number;
            /** Reserved for a future per-topic plan; read by nothing in v1. */
            scopeTopicId: string | null;
            archived: boolean;
            createdAt: Date;
            updatedAt: Date;
        }

        /**
         * The executed contract. `amountMinor`, `currency`, `cycle` and
         * `graceDays` are snapshots taken from the plan at signature; a
         * negotiated contract is this same row with different terms and
         * `termsSource = 'negotiated'`. Amending supersedes rather than edits:
         * every version of a chain shares one `contractGroupId`.
         */
        export interface Subscription {
            id: string;
            userId: string;
            /** Provenance only — the terms below are never re-read from it. */
            planId: string;
            /** The first version sets this to its own id. */
            contractGroupId: string;
            supersedesId: string | null;
            termsSource: Config.ContractTermsSource;
            amountMinor: number;
            currency: string;
            cycle: Config.BillingCycle;
            graceDays: number;
            /** 1..28, so a February due date is always a real day. */
            dueDay: number;
            status: Config.ContractStatus;
            /** YYYY-MM-DD — this version's start, not the student's. */
            startDate: string;
            /** YYYY-MM-DD; set on cancel or supersede. No invoice past it. */
            endDate: string | null;
            termsNote: string;
            signedBy: string;
            signedAt: Date;
            updatedAt: Date;
        }

        /**
         * A charge for one period, snapshot from the contract. The period is
         * the idempotency key of the invoice run. An amount of 0 is issued like
         * any other and settles on arrival.
         */
        export interface Invoice {
            id: string;
            subscriptionId: string;
            userId: string;
            /** YYYY-MM-DD, inclusive. */
            periodStart: string;
            /** YYYY-MM-DD, exclusive. */
            periodEnd: string;
            dueDate: string;
            amountMinor: number;
            currency: string;
            /** Snapshot; the copy `resolveStanding` reads. */
            graceDays: number;
            status: Config.InvoiceStatus;
            issuedAt: Date;
            voidedAt: Date | null;
            voidReason: string | null;
        }

        /**
         * A signed, append-only override on one invoice. Applied by hand;
         * nothing accrues on its own.
         */
        export interface InvoiceAdjustment {
            id: string;
            invoiceId: string;
            kind: Config.AdjustmentKind;
            /** Signed and never zero; negative reduces what is owed. */
            amountMinor: number;
            reason: string;
            appliedBy: string;
            appliedAt: Date;
        }

        /**
         * Money actually received. Append-only: a mistake is corrected by a
         * reversing row whose amount is negative, never by an UPDATE.
         */
        export interface Payment {
            id: string;
            invoiceId: string;
            /** Signed and never zero; negative is a reversal. */
            amountMinor: number;
            currency: string;
            method: Config.PaymentMethod;
            /** When the money moved, not when it was typed in. */
            paidAt: Date;
            /** Receipt number today; a gateway charge id later. */
            externalReference: string | null;
            note: string;
            reversesId: string | null;
            recordedBy: string;
            recordedAt: Date;
        }

        /**
         * "Stop chasing this one." Suppresses the delinquency list and the
         * reminder mail while a dispute is open or a payment is being verified.
         * The debt is unchanged and still counts in every total. A scholarship
         * is a free plan, not a hold.
         */
        export interface BillingStandingHold {
            userId: string;
            reason: string;
            /** YYYY-MM-DD; null never expires. An expired hold is no hold. */
            expiresAt: string | null;
            setBy: string;
            setAt: Date;
        }

        /**
         * The price tag of an event (RFC 0015 section 1). Kept out of `events`
         * so an event carries no money column: an event with no price is simply
         * not for sale. A catalogue row — freely editable, never re-read once a
         * charge has copied it.
         */
        export interface EventPrice {
            eventId: string;
            amountMinor: number;
            currency: string;
            /** Days after issue the charge falls due when no date is picked. */
            dueInDays: number;
            graceDays: number;
            updatedBy: string;
            updatedAt: Date;
        }

        /**
         * One user's participation in one event, as money owed — the
         * event-shaped twin of `Invoice`, on the **extras** rail. Amount,
         * currency, due date and grace are snapshots taken at issue. At most one
         * non-void charge exists per `(eventId, userId)`.
         */
        export interface EventCharge {
            id: string;
            eventId: string;
            userId: string;
            /** Snapshot of the event title at issue. */
            description: string;
            amountMinor: number;
            currency: string;
            /** `negotiated` when the amount differs from the event price. */
            termsSource: Config.ContractTermsSource;
            /** Mandatory (service-enforced) when `termsSource` is negotiated. */
            termsNote: string;
            /** YYYY-MM-DD. */
            dueDate: string;
            /** Snapshot; the copy standing reads. */
            graceDays: number;
            status: Config.ChargeStatus;
            issuedBy: string;
            issuedAt: Date;
            voidedAt: Date | null;
            voidReason: string | null;
        }

        /** A signed, append-only override on one event charge. */
        export interface EventChargeAdjustment {
            id: string;
            chargeId: string;
            kind: Config.AdjustmentKind;
            /** Signed and never zero; negative reduces what is owed. */
            amountMinor: number;
            reason: string;
            appliedBy: string;
            appliedAt: Date;
        }

        /**
         * Money received against one event charge. Append-only: a mistake is
         * corrected by a reversing row whose amount is negative.
         */
        export interface EventChargePayment {
            id: string;
            chargeId: string;
            /** Signed and never zero; negative is a reversal. */
            amountMinor: number;
            currency: string;
            method: Config.PaymentMethod;
            /** When the money moved, not when it was typed in. */
            paidAt: Date;
            externalReference: string | null;
            note: string;
            reversesId: string | null;
            recordedBy: string;
            recordedAt: Date;
        }

        /**
         * One attempt to collect one receivable's open balance through a
         * provider's hosted page (RFC 0026 section 2). **Not money** — money is
         * a `Payment` or an `EventChargePayment`. The receivable is named by
         * `receivable.ts`'s `(kind, id)`, so both rails are payable through one
         * flow; at most one `open` checkout exists per receivable.
         */
        export interface GatewayCheckout {
            /** Also the provider idempotency key and the metadata back-reference. */
            id: string;
            provider: PaymentProviderName;
            receivableKind: ReceivableKind;
            receivableId: string;
            /** The student who owes it. */
            userId: string;
            /** The student, or an admin creating a link on their behalf. */
            createdBy: string;
            /** The balance at creation; what the provider was asked to collect. */
            amountMinor: number;
            currency: string;
            status: Config.CheckoutStatus;
            /** The hosted session / preference id (bare); null until the provider answered. */
            providerSessionId: string | null;
            /** The provider payment id (bare); set when a payment is confirmed. */
            providerPaymentId: string | null;
            /** Exactly one of the two is set on a `paid` row, matching `receivableKind`. */
            invoicePaymentId: string | null;
            chargePaymentId: string | null;
            /** How the payment that closed it `paid` was made: `pix`, `card`, `boleto` or `other`. */
            paidMethod: 'pix' | 'card' | 'boleto' | 'other' | null;
            /** The provider's own name for that method (e.g. `account_money`); never free text. */
            paidMethodLabel: string | null;
            checkoutUrl: string;
            expiresAt: Date;
            createdAt: Date;
            updatedAt: Date;
            closedAt: Date | null;
            /** Last time the reconcile run asked the provider about it. */
            lastCheckedAt: Date | null;
            /** Provider status / mismatch description; never a body. */
            failureDetail: string | null;
            /** Dismissal hides the row from the exceptions list and changes nothing else. */
            dismissedAt: Date | null;
            dismissedBy: string | null;
            dismissNote: string | null;
        }

        /**
         * One provider event (webhook delivery), kept for de-duplication and
         * audit (RFC 0026 section 2). Keyed on `(provider, eventId)`: one row
         * per event however many times it is delivered. A trigger to go and
         * look, never a fact in itself.
         */
        export interface GatewayEvent {
            provider: PaymentProviderName;
            /** The provider's event / notification id — never the payment id. */
            eventId: string;
            type: string;
            providerPaymentId: string | null;
            checkoutId: string | null;
            receivedAt: Date;
            processedAt: Date | null;
            outcome: Config.GatewayEventOutcome;
            /** Every processing attempt, whoever made it. */
            attempts: number;
            /** A message truncated to 1024 characters; never a body. */
            error: string | null;
            dismissedAt: Date | null;
            dismissedBy: string | null;
            dismissNote: string | null;
        }
    }
}