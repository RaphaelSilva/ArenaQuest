import type {
  IBillingRepository,
  BillingPlanRecord,
  BillingPlanFilter,
  UpdateBillingPlanInput,
  BillingStandingHoldRecord,
  CurrencyRecord,
  SubscriptionRecord,
  SubscriptionFilter,
  InvoiceRecord,
  InvoiceWithBalanceRecord,
  InvoiceFilter,
  InvoiceAdjustmentRecord,
  PaymentRecord,
  IMailer,
  MailMessage,
  IUserRepository,
  IEventChargeRepository,
  EventChargeWithBalanceRecord,
} from '@arenaquest/shared/ports';
import { Entities } from '@arenaquest/shared/types/entities';
import { ROLES } from '@arenaquest/shared/constants/roles';
import { addDays, computePeriod, nextPeriod } from '@arenaquest/shared/domain/billing/billing-cycle';
import {
  resolveStanding,
  type StandingInvoice,
} from '@arenaquest/shared/domain/billing/standing-resolver';
import { fromInvoice, resolveRailStanding } from '@arenaquest/shared/domain/billing/receivable';
import { providerMethodsForCurrency, splitGatewayReference } from '@arenaquest/shared/domain/billing/gateway-money';
import { WEB_BILLING_PATH } from '@arenaquest/shared/domain/billing/web-path';
import {
  gatewayPaidDay,
  isUniqueFailure,
  paymentReferenceExists,
  resolveExtrasRail,
  PAYMENT_REFERENCE_EXISTS,
  type ExtrasRailSummary,
  type GatewayRefundKind,
} from '@api/core/billing/event-charge-service';
import { SYSTEM_PAYMENT_ACTOR_ID } from '@api/adapters/db/d1-gateway-repository';
import type { ControllerResult } from '@api/core/result';
import type { LiveCheckout } from '@api/core/payments/gateway-service';

/**
 * BillingService — the rules the schema cannot state (RFC 0013 §4).
 *
 * Pure orchestration over `IBillingRepository`: no D1 symbol, no Hono type, no
 * worker `env`. Four rules shape everything below.
 *
 * 1. **Snapshot, never join.** Signing copies the plan's `amountMinor`,
 *    `currency`, `cycle` and `graceDays` onto the subscription, and issuing an
 *    invoice copies the *subscription's* copy onto the invoice. The plan is a
 *    catalogue: editing it afterwards must leave every signed contract and
 *    every issued invoice byte-identical.
 * 2. **Append-only corrections.** Nothing here updates or deletes a `payments`
 *    or an `invoice_adjustments` row. Changing what a student owes is an
 *    adjustment; undoing a payment is a reversing row with a negative amount.
 * 3. **No automatic money.** The service accrues nothing — no interest, no
 *    percentage late fee, no daily incidence. `surcharge` is only ever written
 *    from an explicit admin request (RFC 0013 #8).
 * 4. **No access effect and no provider.** Nothing here reads or writes an
 *    enrollment grant, and nothing here calls a payment provider. A
 *    provider-confirmed movement reaches the ledger only through the gateway
 *    entry points (`recordGatewayPayment`, `reverseGatewayPayment`,
 *    `recordGatewayRefund`; RFC 0026 §5), which fix `method = 'gateway'` and
 *    the `<provider>:<id>` reference, write through the same repository
 *    statement an admin payment uses and are idempotent on the reference.
 *
 * Every mutation records the acting admin on the row (`signedBy`,
 * `recordedBy`, `appliedBy`) and emits one structured `billing.*` event, in the
 * shape `EnrollmentService` already established. Voiding is the exception that
 * proves the rule: `invoices` has no `voided_by` column by design, so the
 * acting admin for a void is carried by the audit event alone.
 */

const {
  ContractStatus,
  ContractTermsSource,
  InvoiceStatus,
  AdjustmentKind,
  BillingStanding,
  ChargeStatus,
  UserStatus,
  PaymentMethod,
} = Entities.Config;

export { PAYMENT_REFERENCE_EXISTS };
export type { GatewayRefundKind };

/** The only date shape that crosses this module's boundary. */
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The only lifecycle transitions `PATCH /subscriptions/{id}` may request. */
export type LifecycleAction = 'pause' | 'resume' | 'cancel';

export interface CreatePlanCommand {
  name: string;
  description?: string;
  amountMinor: number;
  currency: string;
  cycle: Entities.Config.BillingCycle;
  graceDays: number;
  scopeTopicId?: string | null;
}

export interface SignContractCommand {
  userId: string;
  planId: string;
  dueDay: number;
  startDate: string;
  termsSource: Entities.Config.ContractTermsSource;
  /** Negotiated terms; for a standard contract they must match the plan. */
  amountMinor?: number;
  cycle?: Entities.Config.BillingCycle;
  graceDays?: number;
  /** Mandatory when `termsSource` is `negotiated`. */
  termsNote?: string;
}

export interface ChangeLifecycleCommand {
  action: LifecycleAction;
  /** Cancellation date; defaults to today. Ignored by pause and resume. */
  endDate?: string;
  /**
   * Terms are not changeable through the lifecycle endpoint. They are accepted
   * by the schema only so the refusal can name `/amend` instead of reading as a
   * generic "unrecognised field".
   */
  amountMinor?: number;
  cycle?: Entities.Config.BillingCycle;
  graceDays?: number;
  dueDay?: number;
}

export interface AmendContractCommand {
  startDate: string;
  termsNote: string;
  amountMinor?: number;
  cycle?: Entities.Config.BillingCycle;
  graceDays?: number;
  dueDay?: number;
  termsSource?: Entities.Config.ContractTermsSource;
}

export interface IssueInvoiceCommand {
  subscriptionId: string;
  /** Defaults to the contract's own period containing `referenceDate`. */
  periodStart?: string;
  periodEnd?: string;
  dueDate?: string;
  /** Defaults to the contract's snapshot amount. Zero is a legal invoice. */
  amountMinor?: number;
  /** Which period to bill when the dates are omitted; defaults to today. */
  referenceDate?: string;
}

export interface ApplyAdjustmentCommand {
  kind: Entities.Config.AdjustmentKind;
  /** Signed and never zero; negative reduces what is owed. */
  amountMinor: number;
  reason: string;
}

export interface RecordPaymentCommand {
  /** Strictly positive — a negative amount is a reversal, not a payment. */
  amountMinor: number;
  method: Entities.Config.PaymentMethod;
  paidAt?: string;
  currency?: string;
  externalReference?: string | null;
  note?: string;
}

export interface ReversePaymentCommand {
  reason: string;
  paidAt?: string;
}

/** A provider-confirmed payment, as the provider captured it (RFC 0026 §5). */
export interface RecordGatewayPaymentCommand {
  /** Strictly positive: what the provider captured, not what the checkout asked for. */
  amountMinor: number;
  /** Must equal the invoice's currency; anything else lands nothing. */
  currency: string;
  /** `YYYY-MM-DD` or an ISO timestamp; stored as its UTC day, like an admin payment. */
  paidAt: string;
  /** `<provider>:<provider payment id>`. */
  externalReference: string;
}

/** The refund of a gateway row this ledger knows — the full amount, linked by `reversesId`. */
export interface ReverseGatewayPaymentCommand {
  /** `<provider>:<refund id>` — the refund's own id, never the original's reference. */
  externalReference: string;
  /** `YYYY-MM-DD` or an ISO timestamp. */
  paidAt: string;
  /** Defaults to `provider refund <refund id>`. */
  note?: string;
  /** Defaults to the system actor; the admin refund route names the admin. */
  recordedBy?: string;
}

/** Money that left at the provider with no local original to link (dashboard refund, lost dispute). */
export interface RecordGatewayRefundCommand {
  /** Strictly positive magnitude; the row is written negative. */
  amountMinor: number;
  currency: string;
  /** `YYYY-MM-DD` or an ISO timestamp. */
  paidAt: string;
  /** `<provider>:<refund or dispute id>`. */
  externalReference: string;
  /** Defaults to `refund`. */
  kind?: GatewayRefundKind;
}

/** The landed row, and whether this call wrote it or found it already there. */
export interface GatewayPaymentResult {
  payment: PaymentRecord;
  created: boolean;
}

/**
 * A student's standing, resolved rather than read (RFC 0013 §2).
 *
 * `asOf` travels with the answer because the answer is only true for that day:
 * a hold that expires tonight reports `exempt` today and the underlying
 * standing tomorrow, with nothing having run in between.
 */
export interface StandingSummary {
  userId: string;
  standing: Entities.Config.BillingStanding;
  /** Due date of the oldest unpaid invoice already past due; null if none is. */
  oldestOverdueDate: string | null;
  /** What is still owed. A hold never changes this. */
  outstandingMinor: number;
  /** The day the standing was resolved against — `YYYY-MM-DD`. */
  asOf: string;
}

/**
 * The contract rail of one roster line — RFC 0013's standing, from contract
 * invoices only, beside the contract version it describes.
 */
export interface RosterContractBlock {
  /** The contract the other fields describe: the active one, else the newest. */
  id: string;
  groupId: string;
  status: Entities.Config.ContractStatus;
  /** The next due date of an active contract; null once it is not active. */
  nextDueDate: string | null;
  /** True when the contract's terms were negotiated rather than taken from the plan. */
  negotiatedTerms: boolean;
  standing: Entities.Config.BillingStanding;
  /** Due date of the oldest unpaid invoice already past due; null if none is. */
  oldestOverdueDate: string | null;
  /** What is still owed on the contract. A hold never changes this. */
  outstandingMinor: number;
}

/** The extras rail of one roster line — from event charges only, never held. */
export type RosterExtrasBlock = ExtrasRailSummary;

/**
 * One line of the admin roster: a user with a contract **or** any event charge,
 * with each rail resolved on its own (RFC 0015 §4).
 *
 * There is deliberately **no top-level standing or total**: one number would
 * invite the merge the two rails exist to prevent. `contract` is `null` for a
 * buyer of extras who never signed; `extras` is `null` for a student never
 * charged for one (a voided charge still counts as "charged").
 *
 * `hold` is the stored row, expired or not; whether it is still in force is
 * `contract.standing === 'exempt'` and nothing else. It never reaches `extras`.
 */
export interface RosterEntry {
  userId: string;
  /** The day both rails were resolved against — `YYYY-MM-DD`. */
  asOf: string;
  /** The contract's currency; for a buyer with no contract, their newest charge's. */
  currency: string;
  contract: RosterContractBlock | null;
  extras: RosterExtrasBlock | null;
  hold: BillingStandingHoldRecord | null;
  /** "Pending online payment" (RFC 0026 §7): the student's payments in progress, both rails. */
  pendingCheckouts: RosterPendingCheckouts;
}

/**
 * How many of a student's **open** receivables — contract invoices and event
 * charges together — have a hosted checkout in progress, and when the first
 * of them expires. A count of links, never of money: nothing here is added to
 * a balance, and nothing gates on it.
 */
export interface RosterPendingCheckouts {
  count: number;
  /** ISO timestamp; `null` when `count` is 0. */
  earliestExpiresAt: string | null;
}

/**
 * Every payment in progress, in one read (`GatewayService.listLiveCheckouts`).
 * Injected per call rather than held: the gateway is built on top of this
 * service, so the service cannot be built on top of the gateway.
 */
export type LiveCheckoutReader = () => Promise<ReadonlyArray<LiveCheckout>>;

/** No gateway: what a label under `none`, and a caller that does not ask, read. */
const NO_LIVE_CHECKOUTS: LiveCheckoutReader = async () => [];

export interface RosterFilter {
  /** Contract rail. `exempt` is the held filter: a hold is the only way to reach it. */
  contractStanding?: Entities.Config.BillingStanding;
  /** Extras rail. Never `exempt` — the extras rail has no hold. */
  extrasStanding?: Entities.Config.BillingStanding;
  /**
   * @deprecated RFC 0013's single filter, kept as an alias of
   * `contractStanding` so its meaning does not silently change.
   */
  standing?: Entities.Config.BillingStanding;
  /** The day to resolve against; defaults to today. */
  asOf?: string;
}

/**
 * The one read the roster needs from the extras ledger. Narrowed so the
 * billing service can see charges without being able to write one.
 */
export type ChargeReader = Pick<IEventChargeRepository, 'listCharges'>;

/** No extras ledger: what a service built with a repository alone sees. */
const NO_CHARGES: ChargeReader = { listCharges: async () => [] };

export interface SetHoldCommand {
  /** Mandatory: a hold with no reason quietly becomes permanent. */
  reason: string;
  /** YYYY-MM-DD; omitted or null never expires. */
  expiresAt?: string | null;
}

/** The reason on the hold a provider dispute raises (RFC 0026 §5). */
export const DISPUTE_HOLD_REASON = 'payment under dispute';

export interface DisputeHoldResult {
  /** The hold in force after the call — the dispute's, or the one that was already there. */
  hold: BillingStandingHoldRecord;
  /** `false` when a hold was already in force and was left untouched. */
  raised: boolean;
}

/**
 * "Does this user exist?", injected rather than imported, in the shape
 * `AccountingService` already established. Setting a hold on an unknown id is
 * the only place billing needs to ask identity anything.
 */
export type StudentExistsProbe = (userId: string) => Promise<boolean>;

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function isBlank(value: string | undefined | null): boolean {
  return value === undefined || value === null || value.trim() === '';
}

function badRequest(message: string): ControllerResult<never> {
  return { ok: false, status: 400, error: 'ValidationError', meta: { message } };
}

function notFound(message: string): ControllerResult<never> {
  return { ok: false, status: 404, error: 'NotFound', meta: { message } };
}

function conflict(message: string): ControllerResult<never> {
  return { ok: false, status: 409, error: 'Conflict', meta: { message } };
}

function push<T>(map: Map<string, T[]>, key: string, value: T): void {
  const bucket = map.get(key);
  if (bucket) bucket.push(value);
  else map.set(key, [value]);
}

/**
 * Every invoice that still counts.
 *
 * A voided invoice is excluded — voiding is a decision rather than an
 * arithmetic outcome — and a settled one is left in, because `resolveStanding`
 * drops a non-positive balance itself. Filtering on `invoices.status = 'open'`
 * instead would make standing depend on a *cache* of the balance rather than on
 * the balance, which is the one thing this bounded context never does.
 */
function unvoided(invoices: InvoiceWithBalanceRecord[]): InvoiceWithBalanceRecord[] {
  return invoices.filter((invoice) => invoice.status !== InvoiceStatus.VOID);
}

/** The invoice reduced to the three columns standing depends on. */
function toStandingInvoice(invoice: InvoiceWithBalanceRecord): StandingInvoice {
  return {
    dueDate: invoice.dueDate,
    // The invoice's own snapshot — never the contract's or the plan's.
    graceDays: invoice.graceDays,
    balanceMinor: invoice.balanceMinor,
  };
}

/**
 * The version of a student's contract the roster describes: the active one, or
 * the newest version when the chain is paused, cancelled or superseded. A
 * student who cancelled last month still owes what they owe, so they stay on
 * the roster with their last contract's currency beside the balance.
 */
function currentContract(contracts: SubscriptionRecord[]): SubscriptionRecord {
  const active = contracts.find((contract) => contract.status === ContractStatus.ACTIVE);
  if (active) return active;

  return contracts.reduce((newest, contract) =>
    contract.startDate > newest.startDate ||
    (contract.startDate === newest.startDate && contract.signedAt > newest.signedAt)
      ? contract
      : newest,
  );
}

/** The most recently issued charge — the currency a buyer with no contract is shown in. */
function newestCharge(charges: EventChargeWithBalanceRecord[]): EventChargeWithBalanceRecord {
  return charges.reduce((newest, charge) => (charge.issuedAt > newest.issuedAt ? charge : newest));
}

/**
 * The next date this contract falls due, derived from the cycle rather than
 * from a stored column.
 *
 * Only an active contract has one: a paused or cancelled contract bills
 * nothing, and answering with a date would put a demand on the roster for money
 * that will never be invoiced.
 *
 * A contract row carrying a date or a `dueDay` the calendar cannot honour makes
 * `computePeriod` throw. That is one bad row, and it must not take the whole
 * roster down with it — the entry is reported with no next due date instead.
 */
function nextDueDateOf(contract: SubscriptionRecord, asOf: string): string | null {
  if (contract.status !== ContractStatus.ACTIVE) return null;

  try {
    const period = computePeriod(contract.cycle, contract.startDate, contract.dueDay, asOf);
    if (period.dueDate >= asOf) return period.dueDate;
    return nextPeriod(contract.cycle, contract.startDate, contract.dueDay, period).dueDate;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// The daily run (RFC 0013 §6)
//
// One routine, two callers: the `scheduled` handler in `src/index.ts` and
// `POST /v1/admin/billing/invoices/run`. Never two implementations — a manual
// twin that drifts from the cron path is the failure this shape exists to make
// impossible.
//
// Four rules the run is written to keep, each of which is a way it could lie:
//
// 1. **It writes no money.** The run issues invoices and sends mail. It writes
//    no `invoice_adjustments` row of any kind, `surcharge` included: nothing
//    accrues interest, a percentage, a cap or a daily incidence (RFC 0013 #8).
//    `applyAdjustment` is not reachable from anything below. Since RFC 0015
//    this covers **two ledgers**: the run reads event charges through
//    `ChargeReader` — `listCharges` and nothing else — so it cannot issue,
//    pay, adjust or void a charge, and writes no `event_charge*` row.
//
// Every rule below is kept **per rail**: extras reminders and extras crossings
// are computed from charges alone, beside — never merged with — the contract
// ones, and a contract hold reaches neither (RFC 0015 Resolved #9).
// 2. **Idempotent by construction.** Issuance leans on
//    `UNIQUE (subscription_id, period_start)` rather than on the job having run
//    exactly once, so a retry is a no-op that reports its duplicates as
//    *absorbed* instead of failing.
// 3. **Crossings, not a standing list, and no `last_alerted` column.** What is
//    news is derived by resolving each student's standing twice — once at the
//    previous run's day, once at this one's — and reporting only the movement
//    between them. There is no per-student column to keep in sync, nothing to
//    backfill, and a run told the previous run was today reports nobody.
// 4. **Assert, do not repair.** The balance-versus-cached-status check logs and
//    returns. Rewriting a drifted `invoices.status` would hide the bug that
//    caused the drift.
// ---------------------------------------------------------------------------

/** Who a reminder or a digest is addressed to. */
export interface BillingRecipient {
  userId: string;
  name: string;
  email: string;
}

/**
 * The one thing the run asks identity: an address to mail.
 *
 * Injected rather than imported, in the shape `StudentExistsProbe` already
 * established, so `BillingService` still holds no `IUserRepository` and a
 * node-pool spec can hand it two arrays.
 */
export interface BillingDirectory {
  /** The student's contact details, or `null` when the account is gone. */
  findRecipient(userId: string): Promise<BillingRecipient | null>;
  /** Everyone who should receive the admin digest. */
  listAdmins(): Promise<BillingRecipient[]>;
}

/** Everything the run needs that is not persistence. */
export interface BillingRunDeps {
  mailer: IMailer;
  directory: BillingDirectory;
}

/**
 * The window a run covers, as two `YYYY-MM-DD` days.
 *
 * `since` is **the previous run's day**, and the window is half-open —
 * `(since, asOf]`. That is the whole of "since the previous run": a daily cron
 * walks disjoint one-day windows, so every reminder and every crossing falls
 * inside exactly one of them and fires exactly once, with no `last_sent` and no
 * `last_alerted` column to drift. A caller that re-runs a day it has already
 * run passes `since = asOf` and the window is empty.
 */
export interface BillingRunOptions {
  /** The day to bill and resolve against; defaults to today. */
  asOf?: string;
  /** The previous run's day; defaults to the day before `asOf`. */
  since?: string;
}

/** The two contract notices. There is no sequence and no third (RFC 0013 Non-Goal). */
export type ContractReminderKind = 'due_date' | 'grace_lapsed';

/**
 * The same two notices for an event charge (RFC 0015 Resolved #8), under their
 * own names so the audit log and the digest never mix them with contract ones.
 */
export type ExtrasReminderKind = 'extras_due_date' | 'extras_grace_lapsed';

export type BillingReminderKind = ContractReminderKind | ExtrasReminderKind;

export interface IssuedInvoiceLine {
  invoiceId: string;
  subscriptionId: string;
  userId: string;
  periodStart: string;
  dueDate: string;
  amountMinor: number;
  currency: string;
  /** `paid` already for a free contract's zero-amount invoice. */
  status: Entities.Config.InvoiceStatus;
}

export interface ReminderLine {
  invoiceId: string;
  userId: string;
  kind: ContractReminderKind;
  dueDate: string;
  /** The day the notice is owed — inside `(since, asOf]` or it is not here. */
  triggerOn: string;
  balanceMinor: number;
  currency: string;
  /** False when a hold suppressed it, or when no address could be resolved. */
  sent: boolean;
  /** True when a hold is what kept it quiet. */
  suppressedByHold: boolean;
}

/**
 * One extras notice (RFC 0015 §5). There is no `suppressedByHold`: the extras
 * rail has no hold, and a contract hold does not reach it (Resolved #9).
 */
export interface ExtrasReminderLine {
  chargeId: string;
  eventId: string;
  /** The event title snapshot taken at issue — what the message names. */
  description: string;
  userId: string;
  kind: ExtrasReminderKind;
  dueDate: string;
  /** The day the notice is owed — inside `(since, asOf]` or it is not here. */
  triggerOn: string;
  balanceMinor: number;
  currency: string;
  /** False when no address could be resolved or the mailer failed. */
  sent: boolean;
}

/** What happened to one rail's reminders on one run. */
export interface ReminderCounts {
  /** Handed to `IMailer` successfully. */
  sent: number;
  /** Kept quiet by a hold. Always 0 on the extras rail, which has none. */
  suppressed: number;
  /** No address to send to, or the mailer failed. */
  undeliverable: number;
}

/** One student who moved into `due` or `delinquent` since the previous run. */
export interface StandingCrossingLine {
  userId: string;
  from: Entities.Config.BillingStanding;
  to: Entities.Config.BillingStanding;
  oldestOverdueDate: string | null;
  /** Unchanged by a hold, here as everywhere else. */
  outstandingMinor: number;
  currency: string;
}

/** A cached `invoices.status` that disagrees with the recomputed balance. */
export interface StatusDivergenceLine {
  invoiceId: string;
  userId: string;
  cachedStatus: Entities.Config.InvoiceStatus;
  expectedStatus: Entities.Config.InvoiceStatus;
  balanceMinor: number;
}

/**
 * What one run did — the body of `POST /invoices/run` and the shape the cron
 * logs. Every number here is reported; none of it is persisted.
 */
export interface BillingRunReport {
  asOf: string;
  since: string;
  /** Contracts the run considered: `active`, started, not past their end date. */
  eligibleContracts: number;
  issued: IssuedInvoiceLine[];
  /**
   * Eligible contracts whose period already had an invoice. A second run for
   * one period reports every invoice here and creates none — the retry is a
   * no-op rather than a failure.
   */
  absorbed: number;
  /** Contract reminders only. Extras notices are in `extrasReminders`. */
  reminders: ReminderLine[];
  /** Contract-rail crossings only — "crossed on the monthly fee". */
  crossings: StandingCrossingLine[];
  /** Students a hold kept out of the mail and out of the digest. Contract rail only. */
  suppressedByHold: Array<{ userId: string; outstandingMinor: number }>;
  divergences: StatusDivergenceLine[];
  /** Extras notices (RFC 0015 §5), never suppressed by a contract hold. */
  extrasReminders: ExtrasReminderLine[];
  /** Extras-rail crossings — "crossed on extras". Resolved with no hold. */
  extrasCrossings: StandingCrossingLine[];
  /** Per-rail reminder tallies, never summed across rails. */
  reminderCounts: { contract: ReminderCounts; extras: ReminderCounts };
  /** Messages actually handed to `IMailer`, students and admins together. */
  mailsSent: number;
  adminsNotified: number;
}

/**
 * The counts of one run, for the `job_runs` row that records it (RFC 0025
 * section 3.1). Numbers only: lengths and tallies, never an id, a name or an
 * amount - the report itself is returned to the caller, not persisted.
 */
export function summarizeBillingRun(report: BillingRunReport): Record<string, number> {
  return {
    eligibleContracts: report.eligibleContracts,
    issued: report.issued.length,
    absorbed: report.absorbed,
    reminders: report.reminders.length,
    crossings: report.crossings.length,
    suppressedByHold: report.suppressedByHold.length,
    divergences: report.divergences.length,
    extrasReminders: report.extrasReminders.length,
    extrasCrossings: report.extrasCrossings.length,
    contractRemindersSent: report.reminderCounts.contract.sent,
    contractRemindersSuppressed: report.reminderCounts.contract.suppressed,
    contractRemindersUndeliverable: report.reminderCounts.contract.undeliverable,
    extrasRemindersSent: report.reminderCounts.extras.sent,
    extrasRemindersSuppressed: report.reminderCounts.extras.suppressed,
    extrasRemindersUndeliverable: report.reminderCounts.extras.undeliverable,
    mailsSent: report.mailsSent,
    adminsNotified: report.adminsNotified,
  };
}

/** The actor recorded on an audit line the cron emitted rather than a person. */
export const SCHEDULED_BILLING_ACTOR = 'system:scheduled';

/**
 * A hold is in force on `day` when it exists and has not expired. The same
 * comparison `resolveStanding` makes, applied where mail is suppressed rather
 * than where a label is chosen.
 */
function holdInForce(hold: BillingStandingHoldRecord | undefined, day: string): boolean {
  return hold !== undefined && (hold.expiresAt === null || hold.expiresAt >= day);
}

/**
 * Renders a minor-unit amount for an **email**.
 *
 * The reports never format — they ship integers and the currency's exponent so
 * the client can. A message to a human is the exception: "R$150.00" is the only
 * thing that can be written in a sentence.
 */
function formatAmount(amountMinor: number, currency: CurrencyRecord | null): string {
  const exponent = currency?.exponent ?? 2;
  const symbol = currency?.symbol ?? '';
  const sign = amountMinor < 0 ? '-' : '';
  return `${sign}${symbol}${(Math.abs(amountMinor) / 10 ** exponent).toFixed(exponent)}`;
}

/**
 * Answers the URL of the student's statement page when a receivable in
 * `currency` can be paid online, and `null` when it cannot (RFC 0026 §7).
 *
 * It reads configuration only — never a provider, never the database — and the
 * URL it returns is the statement itself: no checkout id, no token, no amount
 * and no receivable id. A checkout is created when the logged-in student
 * presses *Pay*, so no e-mail ever carries a link that pays an invoice.
 */
export type PayLinkResolver = (currency: string) => string | null;

/** The default: a label with no online payment — the reminders stay as they were. */
const NO_PAY_LINK: PayLinkResolver = () => null;

/** The slice of a registry pay option the link is decided from. */
export interface PayLinkOption {
  provider: string;
  methods: ReadonlyArray<string>;
}

/**
 * Builds the resolver out of the label's pay options and its web origin.
 *
 * The link exists when at least one option offers a method that settles the
 * receivable's currency. An empty registry — `PAYMENTS_PROVIDERS = none`, an
 * invalid list (milestone 30 decision 24) or only retired providers — yields
 * no option and therefore no link. The service also treats a resolver that
 * throws as "no link": a reminder line is never worth a failed billing run.
 */
export function statementPayLink(
  payOptions: () => ReadonlyArray<PayLinkOption>,
  webBaseUrl: string,
): PayLinkResolver {
  const url = `${webBaseUrl.replace(/\/+$/, '')}${WEB_BILLING_PATH}`;
  return (currency) => {
    const payable = payOptions().some(({ provider, methods }) => {
      const settles: ReadonlyArray<string> = providerMethodsForCurrency(provider, currency);
      return methods.some((method) => settles.includes(method));
    });
    return payable ? url : null;
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * The one line a reminder gains when the label offers online payment. It
 * invites and nothing more: not paying loses the student nothing.
 */
interface PayLine {
  text: string;
  html: string;
}

function payLine(url: string): PayLine {
  return {
    text: `You can pay online from your statement: ${url}`,
    html: `You can pay online from <a href="${escapeHtml(url).replace(/"/g, '&quot;')}">your statement</a>.`,
  };
}

/**
 * A reminder's body with the pay line, when there is one, set just before its
 * closing sentence. Without one the lines are returned untouched.
 */
function withPayLine(lines: string[], pay: PayLine | null): string[] {
  return pay ? [...lines.slice(0, -1), pay.text, lines[lines.length - 1]] : lines;
}

/** The plain-text half of a message, mirrored into minimal HTML. */
function asHtml(lines: string[], pay: PayLine | null = null): string {
  const render = (line: string): string => (pay && line === pay.text ? pay.html : escapeHtml(line));
  return `<p>${lines.map(render).join('<br />')}</p>`;
}

export class BillingService {
  constructor(
    private readonly repo: IBillingRepository,
    /**
     * Only `setHold` asks. It defaults to "yes" so every existing caller and
     * every spec that constructs the service with a repository alone keeps
     * working; the container passes the real probe.
     */
    private readonly studentExists: StudentExistsProbe = async () => true,
    /**
     * The extras ledger, read by the roster only. Defaults to an empty one so
     * every existing caller keeps working; the container passes the real
     * `IEventChargeRepository`.
     */
    private readonly charges: ChargeReader = NO_CHARGES,
    /**
     * Only the reminder builders ask (RFC 0026 §7). Defaults to "no link", so
     * every existing caller sends the reminders it always sent; the container
     * passes the resolver built from the label's pay options.
     */
    private readonly payLink: PayLinkResolver = NO_PAY_LINK,
  ) {}

  // -------------------------------------------------------------------------
  // Plans — the catalogue
  // -------------------------------------------------------------------------

  async listPlans(filter: BillingPlanFilter = {}): Promise<ControllerResult<BillingPlanRecord[]>> {
    return { ok: true, data: await this.repo.listPlans(filter) };
  }

  async getPlan(id: string): Promise<ControllerResult<BillingPlanRecord>> {
    const plan = await this.repo.getPlan(id);
    if (!plan) return notFound('plan not found');
    return { ok: true, data: plan };
  }

  async createPlan(
    input: CreatePlanCommand,
    actorId: string,
  ): Promise<ControllerResult<BillingPlanRecord>> {
    // The `currencies` table is the source of truth, not a constant in this
    // file: RFC 0013 §1 has an unknown code "rejected by the database rather
    // than by convention", and decision #13 makes adding a currency a
    // `wrangler d1 execute` rather than a deploy. Reading the row keeps both
    // true — a code inserted by SQL is accepted here the moment it lands —
    // while still turning an unknown one into a clean `400` rather than a
    // raised foreign-key error.
    if (!(await this.repo.getCurrency(input.currency))) {
      return badRequest(`unknown currency "${input.currency}"`);
    }

    const plan = await this.repo.createPlan(input);
    this.audit('billing.create_plan', actorId, { planId: plan.id, currency: plan.currency });
    return { ok: true, data: plan };
  }

  /**
   * The shelf is freely editable precisely because nothing reads it once a
   * contract has copied it — which is why `currency` is absent from
   * `UpdateBillingPlanInput` and cannot be patched here either.
   */
  async updatePlan(
    id: string,
    patch: UpdateBillingPlanInput,
    actorId: string,
  ): Promise<ControllerResult<BillingPlanRecord>> {
    const updated = await this.repo.updatePlan(id, patch);
    if (!updated) return notFound('plan not found');

    this.audit('billing.update_plan', actorId, { planId: updated.id });
    return { ok: true, data: updated };
  }

  // -------------------------------------------------------------------------
  // Contracts
  // -------------------------------------------------------------------------

  async listSubscriptions(
    filter: SubscriptionFilter = {},
  ): Promise<ControllerResult<SubscriptionRecord[]>> {
    return { ok: true, data: await this.repo.listSubscriptions(filter) };
  }

  async getSubscription(id: string): Promise<ControllerResult<SubscriptionRecord>> {
    const subscription = await this.repo.getSubscription(id);
    if (!subscription) return notFound('subscription not found');
    return { ok: true, data: subscription };
  }

  /**
   * Signs a contract, snapshotting the plan's terms onto it.
   *
   * A negotiated contract is the same call with overridden terms, a
   * `termsSource` of `negotiated` and a mandatory reason. A *standard* contract
   * may not carry an override: silently dropping one would leave the admin
   * believing a price they typed had been agreed.
   */
  async signContract(
    input: SignContractCommand,
    actorId: string,
  ): Promise<ControllerResult<SubscriptionRecord>> {
    const plan = await this.repo.getPlan(input.planId);
    if (!plan) return notFound('plan not found');

    const negotiated = input.termsSource === ContractTermsSource.NEGOTIATED;

    if (negotiated && isBlank(input.termsNote)) {
      return badRequest('a negotiated contract requires termsNote explaining why the terms differ');
    }

    if (!negotiated) {
      const overridden =
        (input.amountMinor !== undefined && input.amountMinor !== plan.amountMinor) ||
        (input.cycle !== undefined && input.cycle !== plan.cycle) ||
        (input.graceDays !== undefined && input.graceDays !== plan.graceDays);
      if (overridden) {
        return badRequest(
          "terms differing from the plan require termsSource 'negotiated' and a termsNote",
        );
      }
    }

    // The partial unique index is the second line of defence, not the first:
    // a clean conflict beats a surfaced constraint error.
    const active = await this.repo.getActiveSubscription(input.userId);
    if (active) return conflict('the student already has an active contract');

    const subscription = await this.repo.createSubscription({
      userId: input.userId,
      planId: plan.id,
      // The snapshot. Currency is never overridable — re-denominating is not a
      // negotiation, it is a different contract.
      amountMinor: negotiated ? (input.amountMinor ?? plan.amountMinor) : plan.amountMinor,
      currency: plan.currency,
      cycle: negotiated ? (input.cycle ?? plan.cycle) : plan.cycle,
      graceDays: negotiated ? (input.graceDays ?? plan.graceDays) : plan.graceDays,
      dueDay: input.dueDay,
      termsSource: input.termsSource,
      startDate: input.startDate,
      termsNote: input.termsNote ?? '',
      signedBy: actorId,
    });

    this.audit('billing.sign_contract', actorId, {
      userId: subscription.userId,
      subscriptionId: subscription.id,
      contractGroupId: subscription.contractGroupId,
      termsSource: subscription.termsSource,
    });

    return { ok: true, data: subscription };
  }

  /**
   * Pause, resume or cancel — and nothing else. Terms move only through
   * `amendContract`, which supersedes rather than edits.
   */
  async changeLifecycle(
    id: string,
    command: ChangeLifecycleCommand,
    actorId: string,
  ): Promise<ControllerResult<SubscriptionRecord>> {
    const attemptedTerms =
      command.amountMinor !== undefined ||
      command.cycle !== undefined ||
      command.graceDays !== undefined ||
      command.dueDay !== undefined;
    if (attemptedTerms) {
      return badRequest(
        'this endpoint changes the lifecycle only; amend the contract at POST /subscriptions/{id}/amend to change its terms',
      );
    }

    const subscription = await this.repo.getSubscription(id);
    if (!subscription) return notFound('subscription not found');

    const { action } = command;

    if (action === 'pause' && subscription.status !== ContractStatus.ACTIVE) {
      return conflict('only an active contract can be paused');
    }
    if (action === 'resume' && subscription.status !== ContractStatus.PAUSED) {
      return conflict('only a paused contract can be resumed');
    }
    if (
      action === 'cancel' &&
      subscription.status !== ContractStatus.ACTIVE &&
      subscription.status !== ContractStatus.PAUSED
    ) {
      return conflict('only a live contract can be cancelled');
    }

    const nextStatus =
      action === 'pause'
        ? ContractStatus.PAUSED
        : action === 'resume'
          ? ContractStatus.ACTIVE
          : ContractStatus.CANCELLED;

    // Cancelling closes the contract; resuming reopens one that was never
    // closed, so `endDate` is left exactly as it was for pause and resume.
    const endDate = action === 'cancel' ? (command.endDate ?? today()) : undefined;

    const updated = await this.repo.updateSubscriptionStatus(id, nextStatus, endDate);
    if (!updated) return notFound('subscription not found');

    this.audit('billing.change_lifecycle', actorId, {
      userId: updated.userId,
      subscriptionId: updated.id,
      action,
      status: updated.status,
      endDate: updated.endDate,
    });

    return { ok: true, data: updated };
  }

  /**
   * Renegotiation: the live version closes to `superseded` with its `endDate`
   * set and one new `active` row opens carrying `supersedesId` and the same
   * `contractGroupId`. Amending anything but the live version is refused here
   * rather than at `idx_subscriptions_one_successor`.
   */
  async amendContract(
    id: string,
    command: AmendContractCommand,
    actorId: string,
  ): Promise<ControllerResult<SubscriptionRecord>> {
    if (isBlank(command.termsNote)) {
      return badRequest('an amendment requires termsNote explaining the renegotiation');
    }

    const current = await this.repo.getSubscription(id);
    if (!current) return notFound('subscription not found');
    if (current.status !== ContractStatus.ACTIVE) {
      return conflict(
        `only the active version of a contract can be amended; this one is "${current.status}"`,
      );
    }

    const amended = await this.repo.amendSubscription({
      subscriptionId: id,
      amountMinor: command.amountMinor,
      cycle: command.cycle,
      graceDays: command.graceDays,
      dueDay: command.dueDay,
      termsSource: command.termsSource,
      startDate: command.startDate,
      termsNote: command.termsNote,
      signedBy: actorId,
    });

    this.audit('billing.amend_contract', actorId, {
      userId: amended.userId,
      subscriptionId: amended.id,
      supersedesId: amended.supersedesId,
      contractGroupId: amended.contractGroupId,
    });

    return { ok: true, data: amended };
  }

  // -------------------------------------------------------------------------
  // Invoices
  // -------------------------------------------------------------------------

  async listInvoices(filter: InvoiceFilter): Promise<ControllerResult<InvoiceWithBalanceRecord[]>> {
    return { ok: true, data: await this.repo.listInvoices(filter) };
  }

  async getInvoice(id: string): Promise<ControllerResult<InvoiceWithBalanceRecord>> {
    const invoice = await this.repo.getInvoice(id);
    if (!invoice) return notFound('invoice not found');
    return { ok: true, data: invoice };
  }

  /** One ledger row, whatever its sign — what the admin's reversal branches on. */
  async getPayment(id: string): Promise<ControllerResult<PaymentRecord>> {
    const payment = await this.repo.getPayment(id);
    if (!payment) return notFound('payment not found');
    return { ok: true, data: payment };
  }

  /**
   * Issues one invoice by hand, snapshotting the **contract's** terms — never
   * the plan's, which may have moved since the signature.
   */
  async issueAdHocInvoice(
    command: IssueInvoiceCommand,
    actorId: string,
  ): Promise<ControllerResult<InvoiceRecord>> {
    const subscription = await this.repo.getSubscription(command.subscriptionId);
    if (!subscription) return notFound('subscription not found');

    if (
      subscription.status === ContractStatus.CANCELLED ||
      subscription.status === ContractStatus.SUPERSEDED
    ) {
      return conflict(`a "${subscription.status}" contract cannot be billed`);
    }

    const period = computePeriod(
      subscription.cycle,
      subscription.startDate,
      subscription.dueDay,
      command.referenceDate ?? today(),
    );

    const periodStart = command.periodStart ?? period.periodStart;
    const periodEnd = command.periodEnd ?? period.periodEnd;
    const dueDate = command.dueDate ?? period.dueDate;

    if (periodEnd <= periodStart) {
      return badRequest('periodEnd must be after periodStart');
    }

    const amountMinor = command.amountMinor ?? subscription.amountMinor;
    if (amountMinor < 0) return badRequest('amountMinor must be zero or positive');

    // `UNIQUE (subscription_id, period_start)` is what makes the monthly run
    // idempotent; hitting it from here would surface as a constraint error.
    const existing = await this.repo.listInvoices({ subscriptionId: subscription.id });
    if (existing.some((invoice) => invoice.periodStart === periodStart)) {
      return conflict(`the contract already has an invoice for the period starting ${periodStart}`);
    }

    const invoice = await this.repo.createInvoice({
      subscriptionId: subscription.id,
      userId: subscription.userId,
      periodStart,
      periodEnd,
      dueDate,
      amountMinor,
      // The contract's snapshot, copied forward. `resolveStanding` reads the
      // invoice's own `graceDays`, so it must be the one in force at issue.
      currency: subscription.currency,
      graceDays: subscription.graceDays,
    });

    this.audit('billing.issue_invoice', actorId, {
      userId: invoice.userId,
      subscriptionId: invoice.subscriptionId,
      invoiceId: invoice.id,
      amountMinor: invoice.amountMinor,
      currency: invoice.currency,
    });

    return { ok: true, data: invoice };
  }

  /**
   * Voiding demands a reason. The acting admin is not persisted: `invoices` has
   * `voided_at` and `void_reason` and no `voided_by` column by design, so the
   * actor lives in the audit event below and nowhere else.
   */
  async voidInvoice(
    id: string,
    reason: string,
    actorId: string,
  ): Promise<ControllerResult<InvoiceRecord>> {
    if (isBlank(reason)) return badRequest('voiding an invoice requires a reason');

    const invoice = await this.repo.getInvoice(id);
    if (!invoice) return notFound('invoice not found');
    if (invoice.status === InvoiceStatus.VOID) return conflict('the invoice is already void');

    const voided = await this.repo.voidInvoice(id, reason.trim(), actorId);
    if (!voided) return notFound('invoice not found');

    this.audit('billing.void_invoice', actorId, {
      userId: voided.userId,
      invoiceId: voided.id,
      reason: voided.voidReason,
    });

    return { ok: true, data: voided };
  }

  // -------------------------------------------------------------------------
  // Ledger — append-only on both tables
  // -------------------------------------------------------------------------

  /**
   * Appends a signed override. Negative reduces what is owed; `surcharge` is
   * written here and only here, from an explicit admin request — nothing in
   * this service accrues one.
   */
  async applyAdjustment(
    invoiceId: string,
    command: ApplyAdjustmentCommand,
    actorId: string,
  ): Promise<ControllerResult<InvoiceAdjustmentRecord>> {
    if (command.amountMinor === 0) {
      return badRequest('an adjustment amount must not be zero');
    }
    if (isBlank(command.reason)) {
      return badRequest('an adjustment requires a reason');
    }

    const invoice = await this.repo.getInvoice(invoiceId);
    if (!invoice) return notFound('invoice not found');
    if (invoice.status === InvoiceStatus.VOID) {
      return conflict('a void invoice cannot be adjusted');
    }

    const adjustment = await this.repo.applyAdjustment({
      invoiceId,
      kind: command.kind,
      amountMinor: command.amountMinor,
      reason: command.reason.trim(),
      appliedBy: actorId,
    });

    this.audit('billing.apply_adjustment', actorId, {
      userId: invoice.userId,
      invoiceId,
      adjustmentId: adjustment.id,
      kind: adjustment.kind,
      amountMinor: adjustment.amountMinor,
      // Every kind is applied by hand; this flag exists so an audit reader can
      // answer "did anything ever accrue a fee?" with a grep.
      manual: true,
      surcharge: adjustment.kind === AdjustmentKind.SURCHARGE,
    });

    return { ok: true, data: adjustment };
  }

  /** Records money received. A payment against a voided invoice is refused. */
  async recordPayment(
    invoiceId: string,
    command: RecordPaymentCommand,
    actorId: string,
  ): Promise<ControllerResult<PaymentRecord>> {
    return this.writePayment(invoiceId, command, actorId);
  }

  /**
   * The one place a positive payment row is written on this rail — the admin
   * form and `recordGatewayPayment` (`landed`) both end here, so the guards
   * and the status refresh cannot drift apart.
   *
   * A `gateway` row is keyed on its reference: it must read `<known
   * provider>:<id>` (`400`), and one already on the ledger is `409
   * PAYMENT_REFERENCE_EXISTS` — checked before the insert and again when the
   * partial unique index refuses a concurrent twin.
   */
  private async writePayment(
    invoiceId: string,
    command: RecordPaymentCommand,
    actorId: string,
    landed = false,
  ): Promise<ControllerResult<PaymentRecord>> {
    if (command.amountMinor <= 0) {
      return badRequest('a payment amount must be positive; undo a payment with a reversal');
    }
    const viaGateway = command.method === PaymentMethod.GATEWAY;
    const reference = command.externalReference ?? null;
    if (viaGateway && !splitGatewayReference(reference)) {
      return badRequest('a gateway payment needs an externalReference of the form "<provider>:<id>"');
    }

    const invoice = await this.repo.getInvoice(invoiceId);
    if (!invoice) return notFound('invoice not found');
    if (invoice.status === InvoiceStatus.VOID) {
      return conflict('a void invoice cannot receive a payment');
    }

    if (command.currency !== undefined && command.currency !== invoice.currency) {
      return badRequest(
        `the payment currency "${command.currency}" differs from the invoice currency "${invoice.currency}"`,
      );
    }

    if (viaGateway && reference !== null) {
      const existing = await this.repo.findGatewayPayment(reference);
      if (existing) return paymentReferenceExists(existing.id);
    }

    let payment: PaymentRecord;
    try {
      payment = await this.repo.recordPayment({
        invoiceId,
        amountMinor: command.amountMinor,
        currency: invoice.currency,
        method: command.method,
        paidAt: command.paidAt ?? today(),
        externalReference: reference,
        note: command.note ?? '',
        reversesId: null,
        recordedBy: actorId,
      });
    } catch (error) {
      if (viaGateway && reference !== null && isUniqueFailure(error)) {
        const winner = await this.repo.findGatewayPayment(reference);
        if (winner) return paymentReferenceExists(winner.id);
      }
      throw error;
    }

    if (landed) {
      // A landed gateway payment is audited by ids only (RFC 0026 §5).
      this.audit('payments.gateway_landed', actorId, {
        rail: 'contract',
        userId: invoice.userId,
        invoiceId,
        paymentId: payment.id,
      });
    } else {
      this.audit('billing.record_payment', actorId, {
        userId: invoice.userId,
        invoiceId,
        paymentId: payment.id,
        amountMinor: payment.amountMinor,
        currency: payment.currency,
        method: payment.method,
      });
    }

    return { ok: true, data: payment };
  }

  /**
   * Undoes a payment by **appending** its mirror image: a row with the negated
   * amount and `reversesId` set. The original is never updated and never
   * deleted, so the invoice's history still shows the money arriving and
   * leaving. `idx_payments_one_reversal` backs the conflict below up.
   */
  async reversePayment(
    paymentId: string,
    command: ReversePaymentCommand,
    actorId: string,
  ): Promise<ControllerResult<PaymentRecord>> {
    if (isBlank(command.reason)) {
      return badRequest('a reversal requires a reason');
    }

    const original = await this.repo.getPayment(paymentId);
    if (!original) return notFound('payment not found');
    if (original.method === PaymentMethod.GATEWAY) {
      // The mirror row would copy the original's reference, which the ledger
      // admits once; and the money is at a provider, which must return it
      // first (`GatewayService.refundInvoicePayment`, RFC 0026 §5).
      return conflict('a gateway payment is reversed by refunding it at its provider');
    }
    if (original.reversesId !== null) {
      return conflict('a reversal cannot itself be reversed');
    }

    const ledger = await this.repo.listLedger({ invoiceId: original.invoiceId });
    const alreadyReversed = ledger.some(
      (entry) => entry.entry === 'payment' && entry.payment.reversesId === paymentId,
    );
    if (alreadyReversed) return conflict('the payment has already been reversed');

    const reversal = await this.repo.recordPayment({
      invoiceId: original.invoiceId,
      amountMinor: -original.amountMinor,
      currency: original.currency,
      method: original.method,
      paidAt: command.paidAt ?? today(),
      externalReference: original.externalReference,
      note: command.reason.trim(),
      reversesId: original.id,
      recordedBy: actorId,
    });

    this.audit('billing.reverse_payment', actorId, {
      invoiceId: original.invoiceId,
      paymentId: reversal.id,
      reversesId: original.id,
      amountMinor: reversal.amountMinor,
      reason: reversal.note,
    });

    return { ok: true, data: reversal };
  }

  // -------------------------------------------------------------------------
  // Gateway entry points (RFC 0026 §5) — idempotent on the reference
  // -------------------------------------------------------------------------

  /**
   * Lands a provider-confirmed payment: an ordinary payment row with `method =
   * 'gateway'`, recorded by the system actor. A reference already on the
   * ledger returns that row with `created: false` and writes nothing —
   * whatever the invoice's state has become since. An overpayment is a credit,
   * exactly as it is for an admin payment.
   */
  async recordGatewayPayment(
    invoiceId: string,
    command: RecordGatewayPaymentCommand,
  ): Promise<ControllerResult<GatewayPaymentResult>> {
    if (!splitGatewayReference(command.externalReference)) {
      return badRequest('a gateway payment needs an externalReference of the form "<provider>:<id>"');
    }
    const paidAt = gatewayPaidDay(command.paidAt);
    if (!paidAt) return badRequest('paidAt must be a YYYY-MM-DD date or an ISO timestamp');

    const existing = await this.repo.findGatewayPayment(command.externalReference);
    if (existing) return { ok: true, data: { payment: existing, created: false } };

    const written = await this.writePayment(
      invoiceId,
      {
        amountMinor: command.amountMinor,
        currency: command.currency,
        method: PaymentMethod.GATEWAY,
        paidAt,
        externalReference: command.externalReference,
      },
      SYSTEM_PAYMENT_ACTOR_ID,
      true,
    );
    if (written.ok) return { ok: true, data: { payment: written.data, created: true } };
    if (written.error !== PAYMENT_REFERENCE_EXISTS) return written;

    // A concurrent call won the insert: its row is the answer.
    const winner = await this.repo.findGatewayPayment(command.externalReference);
    if (!winner) return written;
    return { ok: true, data: { payment: winner, created: false } };
  }

  /**
   * Reverses a gateway row this ledger knows, in full: the mirror amount,
   * `reversesId` set, and the provider's **refund id** as the row's own
   * reference — never the original's, which the partial unique index would
   * refuse. A refund id already on the ledger (this call's twin, or the
   * provider's notification landing it first with no link) is returned with
   * `created: false`.
   */
  async reverseGatewayPayment(
    paymentId: string,
    command: ReverseGatewayPaymentCommand,
  ): Promise<ControllerResult<GatewayPaymentResult>> {
    const refund = splitGatewayReference(command.externalReference);
    if (!refund) {
      return badRequest('a gateway reversal needs an externalReference of the form "<provider>:<refund id>"');
    }
    const paidAt = gatewayPaidDay(command.paidAt);
    if (!paidAt) return badRequest('paidAt must be a YYYY-MM-DD date or an ISO timestamp');

    const original = await this.repo.getPayment(paymentId);
    if (!original) return notFound('payment not found');
    if (original.method !== PaymentMethod.GATEWAY) {
      return conflict('only a gateway payment is reversed through the gateway');
    }
    if (original.reversesId !== null || original.amountMinor <= 0) {
      return conflict('a reversal cannot itself be reversed');
    }
    if (original.externalReference === command.externalReference) {
      return badRequest("a reversal carries the refund id, never the original payment's reference");
    }
    if (splitGatewayReference(original.externalReference)?.provider !== refund.provider) {
      return badRequest('the refund belongs to another provider than the payment it reverses');
    }

    const existing = await this.repo.findGatewayPayment(command.externalReference);
    if (existing) return { ok: true, data: { payment: existing, created: false } };

    const ledger = await this.repo.listLedger({ invoiceId: original.invoiceId });
    const alreadyReversed = ledger.some(
      (entry) => entry.entry === 'payment' && entry.payment.reversesId === paymentId,
    );
    if (alreadyReversed) return conflict('the payment has already been reversed');

    const recordedBy = command.recordedBy ?? SYSTEM_PAYMENT_ACTOR_ID;
    let reversal: PaymentRecord;
    try {
      reversal = await this.repo.recordPayment({
        invoiceId: original.invoiceId,
        amountMinor: -original.amountMinor,
        currency: original.currency,
        method: PaymentMethod.GATEWAY,
        paidAt,
        externalReference: command.externalReference,
        note: isBlank(command.note) ? `provider refund ${refund.id}` : command.note!.trim(),
        reversesId: original.id,
        recordedBy,
      });
    } catch (error) {
      if (!isUniqueFailure(error)) throw error;
      const winner = await this.repo.findGatewayPayment(command.externalReference);
      if (winner) return { ok: true, data: { payment: winner, created: false } };
      // Not the reference: `idx_payments_one_reversal` fired.
      return conflict('the payment has already been reversed');
    }

    this.audit('payments.gateway_reversed', recordedBy, {
      rail: 'contract',
      invoiceId: original.invoiceId,
      paymentId: reversal.id,
      reversesId: original.id,
    });

    return { ok: true, data: { payment: reversal, created: true } };
  }

  /**
   * Books money that left at the provider with no local original to link — a
   * refund made in the provider's dashboard (full or partial) or a lost
   * dispute: a **negative** gateway row, `reversesId` null, keyed on the
   * provider's refund or dispute id and named in the note. Like an admin
   * reversal, it does not ask whether the invoice is void.
   */
  async recordGatewayRefund(
    invoiceId: string,
    command: RecordGatewayRefundCommand,
  ): Promise<ControllerResult<GatewayPaymentResult>> {
    const reference = splitGatewayReference(command.externalReference);
    if (!reference) {
      return badRequest('a gateway refund needs an externalReference of the form "<provider>:<id>"');
    }
    if (!Number.isInteger(command.amountMinor) || command.amountMinor <= 0) {
      return badRequest('a refund amount is a positive count of minor units; it is written negative');
    }
    const paidAt = gatewayPaidDay(command.paidAt);
    if (!paidAt) return badRequest('paidAt must be a YYYY-MM-DD date or an ISO timestamp');

    const existing = await this.repo.findGatewayPayment(command.externalReference);
    if (existing) return { ok: true, data: { payment: existing, created: false } };

    const invoice = await this.repo.getInvoice(invoiceId);
    if (!invoice) return notFound('invoice not found');
    if (command.currency !== invoice.currency) {
      return badRequest(
        `the refund currency "${command.currency}" differs from the invoice currency "${invoice.currency}"`,
      );
    }

    const kind: GatewayRefundKind = command.kind ?? 'refund';
    let refund: PaymentRecord;
    try {
      refund = await this.repo.recordPayment({
        invoiceId,
        amountMinor: -command.amountMinor,
        currency: invoice.currency,
        method: PaymentMethod.GATEWAY,
        paidAt,
        externalReference: command.externalReference,
        note: `provider ${kind} ${reference.id}`,
        reversesId: null,
        recordedBy: SYSTEM_PAYMENT_ACTOR_ID,
      });
    } catch (error) {
      if (!isUniqueFailure(error)) throw error;
      const winner = await this.repo.findGatewayPayment(command.externalReference);
      if (!winner) throw error;
      return { ok: true, data: { payment: winner, created: false } };
    }

    this.audit('payments.gateway_refund_landed', SYSTEM_PAYMENT_ACTOR_ID, {
      rail: 'contract',
      kind,
      userId: invoice.userId,
      invoiceId,
      paymentId: refund.id,
    });

    return { ok: true, data: { payment: refund, created: true } };
  }

  // -------------------------------------------------------------------------
  // Standing, the roster and holds (RFC 0013 §2)
  //
  // Standing is **resolved, never stored**: there is no standing column, no
  // cached value and no job that writes one. It is also **reported, never
  // enforced** — nothing below reads or writes an enrollment grant, and no
  // caller of these methods is a guard. A student sitting `delinquent` keeps
  // exactly the access they had the day before.
  // -------------------------------------------------------------------------

  /** One student's standing, resolved from their rows and a calendar date. */
  async getStanding(userId: string, asOf?: string): Promise<ControllerResult<StandingSummary>> {
    const day = asOf ?? today();

    const [invoices, hold] = await Promise.all([
      this.repo.listInvoices({ userId }),
      this.repo.getHold(userId),
    ]);

    return {
      ok: true,
      data: {
        userId,
        asOf: day,
        // The contract rail only: an invoice list cannot carry a charge, and
        // `resolveRailStanding` throws if one ever did.
        ...resolveRailStanding(
          'contract',
          unvoided(invoices).map(fromInvoice),
          hold ? { expiresAt: hold.expiresAt } : null,
          day,
        ),
      },
    };
  }

  /**
   * Every user with a contract **or** any event charge, each rail resolved on
   * its own (RFC 0015 §4).
   *
   * **Four aggregate reads, not four per student.** This is the everyday admin
   * screen and it lists the whole dojo, so contracts, invoices, charges and
   * holds are each fetched **once** and joined in memory. Calling
   * `getStanding` in a loop here would issue two queries per student and is
   * exactly the regression the roster's query-count test exists to catch.
   *
   * The two rails never meet: invoices go to `resolveRailStanding('contract')`
   * with the hold, charges go to `resolveExtrasRail` without it, and the
   * iteration is over the union of **user ids**, never of receivables.
   *
   * `liveCheckouts` is a fifth set-based read — every payment in progress, at
   * once — joined in memory like the other four. A checkout counts only while
   * its receivable is still `open`, the statement's own rule, so a roster line
   * and the student's statement never disagree about what is pending.
   */
  async listStudentRoster(
    filter: RosterFilter = {},
    liveCheckouts: LiveCheckoutReader = NO_LIVE_CHECKOUTS,
  ): Promise<ControllerResult<RosterEntry[]>> {
    const asOf = filter.asOf ?? today();

    if (
      filter.standing !== undefined &&
      filter.contractStanding !== undefined &&
      filter.standing !== filter.contractStanding
    ) {
      return badRequest('`standing` is an alias of `contractStanding`; the two cannot disagree');
    }
    const contractStanding = filter.contractStanding ?? filter.standing;

    const [subscriptions, invoices, charges, holds, live] = await Promise.all([
      this.repo.listSubscriptions({}),
      this.repo.listInvoices({}),
      this.charges.listCharges({}),
      this.repo.listHolds(),
      liveCheckouts(),
    ]);

    // Receivables a checkout can still be collecting: `open` on either rail.
    const openReceivables = new Set<string>();
    for (const invoice of invoices) {
      if (invoice.status === InvoiceStatus.OPEN) openReceivables.add(`invoice:${invoice.id}`);
    }
    for (const charge of charges) {
      if (charge.status === ChargeStatus.OPEN) openReceivables.add(`event_charge:${charge.id}`);
    }
    const pendingByUser = new Map<string, RosterPendingCheckouts>();
    for (const checkout of live) {
      if (!openReceivables.has(`${checkout.receivableKind}:${checkout.receivableId}`)) continue;
      const known = pendingByUser.get(checkout.userId) ?? { count: 0, earliestExpiresAt: null };
      const expiresAt = checkout.pending.expiresAt;
      pendingByUser.set(checkout.userId, {
        count: known.count + 1,
        earliestExpiresAt:
          known.earliestExpiresAt === null || Date.parse(expiresAt) < Date.parse(known.earliestExpiresAt)
            ? expiresAt
            : known.earliestExpiresAt,
      });
    }

    const invoicesByUser = new Map<string, InvoiceWithBalanceRecord[]>();
    for (const invoice of unvoided(invoices)) push(invoicesByUser, invoice.userId, invoice);

    const contractsByUser = new Map<string, SubscriptionRecord[]>();
    for (const contract of subscriptions) push(contractsByUser, contract.userId, contract);

    const chargesByUser = new Map<string, EventChargeWithBalanceRecord[]>();
    for (const charge of charges) push(chargesByUser, charge.userId, charge);

    const holdByUser = new Map(holds.map((hold) => [hold.userId, hold]));

    // The union of **users**, never of receivables.
    const userIds = new Set<string>([...contractsByUser.keys(), ...chargesByUser.keys()]);

    const entries: RosterEntry[] = [];
    for (const userId of userIds) {
      const contracts = contractsByUser.get(userId);
      const userCharges = chargesByUser.get(userId);
      const hold = holdByUser.get(userId) ?? null;

      let contract: RosterContractBlock | null = null;
      let currency: string;
      if (contracts) {
        const current = currentContract(contracts);
        currency = current.currency;
        // The same pure function `getStanding` reaches. An expired hold is
        // dropped here by comparing it against `asOf` — no cleanup job ever
        // deletes the row, and none needs to.
        const resolved = resolveRailStanding(
          'contract',
          (invoicesByUser.get(userId) ?? []).map(fromInvoice),
          hold ? { expiresAt: hold.expiresAt } : null,
          asOf,
        );
        contract = {
          id: current.id,
          groupId: current.contractGroupId,
          status: current.status,
          nextDueDate: nextDueDateOf(current, asOf),
          negotiatedTerms: current.termsSource === ContractTermsSource.NEGOTIATED,
          ...resolved,
        };
      } else {
        // In the union only through a charge, so `userCharges` is non-empty.
        currency = newestCharge(userCharges!).currency;
      }

      // No hold here, ever: a contract hold is not an arrangement about an extra.
      const extras = userCharges ? resolveExtrasRail(userCharges, asOf) : null;

      entries.push({
        userId,
        asOf,
        currency,
        contract,
        extras,
        hold,
        pendingCheckouts: pendingByUser.get(userId) ?? { count: 0, earliestExpiresAt: null },
      });
    }

    const filtered = entries.filter(
      (entry) =>
        (contractStanding === undefined || entry.contract?.standing === contractStanding) &&
        (filter.extrasStanding === undefined || entry.extras?.standing === filter.extrasStanding),
    );

    // The monthly fee first, then extras — the order the screen is read in —
    // and by id inside a tie so the listing is stable between two requests.
    // The two amounts are compared in turn, never added.
    filtered.sort(
      (a, b) =>
        (b.contract?.outstandingMinor ?? 0) - (a.contract?.outstandingMinor ?? 0) ||
        (b.extras?.outstandingMinor ?? 0) - (a.extras?.outstandingMinor ?? 0) ||
        (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0),
    );

    return { ok: true, data: filtered };
  }

  /**
   * "Stop chasing this one."
   *
   * A hold suppresses an alert, never a permission and never a total: it moves
   * the *reported* standing to `exempt` and takes the student out of the
   * delinquency listing and the reminder mail. Their balance is untouched, and
   * still appears in the movement report, the aging report and their statement.
   *
   * The reason and the acting admin are mandatory so a hold meant for a month
   * cannot quietly become permanent, and `expiresAt` needs nothing to run: the
   * day after it passes, `resolveStanding` reports the underlying standing
   * again from the same unchanged row.
   */
  async setHold(
    userId: string,
    command: SetHoldCommand,
    actorId: string,
  ): Promise<ControllerResult<BillingStandingHoldRecord>> {
    if (isBlank(command.reason)) {
      return badRequest('a standing hold requires a reason');
    }
    if (!(await this.studentExists(userId))) return notFound('student not found');

    const hold = await this.repo.setHold({
      userId,
      reason: command.reason.trim(),
      expiresAt: command.expiresAt ?? null,
      setBy: actorId,
    });

    this.audit('billing.set_hold', actorId, {
      userId: hold.userId,
      reason: hold.reason,
      expiresAt: hold.expiresAt,
    });

    return { ok: true, data: hold };
  }

  /** Removes the hold. The debt it was hiding from the listing was never touched. */
  async clearHold(userId: string, actorId: string): Promise<ControllerResult<null>> {
    const existing = await this.repo.getHold(userId);
    if (!existing) return notFound('no standing hold is set for this student');

    await this.repo.clearHold(userId);

    this.audit('billing.clear_hold', actorId, {
      userId,
      reason: existing.reason,
      expiresAt: existing.expiresAt,
    });

    return { ok: true, data: null };
  }

  /**
   * The dispute hold (RFC 0026 §5): "stop chasing this one — a payment is
   * being verified", raised by the system actor when a provider opens a
   * dispute on a contract-rail payment. Never called for an event charge.
   *
   * A hold already in force is left exactly as it is — an admin's arrangement
   * outranks the machine's — and the call reports `raised: false`. Like every
   * hold it changes a reported standing, never a balance or a permission.
   */
  async raiseDisputeHold(userId: string): Promise<ControllerResult<DisputeHoldResult>> {
    const existing = await this.repo.getHold(userId);
    if (existing && holdInForce(existing, today())) {
      return { ok: true, data: { hold: existing, raised: false } };
    }

    const hold = await this.repo.setHold({
      userId,
      reason: DISPUTE_HOLD_REASON,
      expiresAt: null,
      setBy: SYSTEM_PAYMENT_ACTOR_ID,
    });

    this.audit('billing.set_hold', SYSTEM_PAYMENT_ACTOR_ID, {
      userId: hold.userId,
      reason: hold.reason,
      expiresAt: hold.expiresAt,
    });

    return { ok: true, data: { hold, raised: true } };
  }

  /**
   * Releases the dispute hold when the dispute closes, won or lost. Only a hold
   * the system actor wrote is removed: one an admin set — before the dispute,
   * or in its place — is not the gateway's to lift. An admin may still lift
   * the dispute hold earlier through `clearHold`; this then finds nothing.
   */
  async releaseDisputeHold(userId: string): Promise<ControllerResult<{ released: boolean }>> {
    const existing = await this.repo.getHold(userId);
    if (!existing || existing.setBy !== SYSTEM_PAYMENT_ACTOR_ID) {
      return { ok: true, data: { released: false } };
    }

    await this.repo.clearHold(userId);

    this.audit('billing.clear_hold', SYSTEM_PAYMENT_ACTOR_ID, {
      userId,
      reason: existing.reason,
      expiresAt: existing.expiresAt,
    });

    return { ok: true, data: { released: true } };
  }

  // -------------------------------------------------------------------------
  // The daily run (RFC 0013 §6)
  //
  // The cron calls this; `POST /v1/admin/billing/invoices/run` calls this. One
  // routine, two callers.
  // -------------------------------------------------------------------------

  /**
   * Issues, reminds, digests and asserts — in that order, for one day.
   *
   * It writes exactly one kind of row: an `invoices` row for a period that had
   * none. No payment, no adjustment, no status repair and no hold — and on the
   * extras ledger nothing at all: charges are read for reminders and crossings,
   * and only ever issued by a person (RFC 0015 §5).
   */
  async runBillingCycle(
    deps: BillingRunDeps,
    options: BillingRunOptions = {},
    actorId: string = SCHEDULED_BILLING_ACTOR,
  ): Promise<ControllerResult<BillingRunReport>> {
    const asOf = options.asOf ?? today();
    if (!ISO_DAY.test(asOf)) return badRequest('asOf must be a YYYY-MM-DD date');

    const since = options.since ?? addDays(asOf, -1);
    if (!ISO_DAY.test(since)) return badRequest('since must be a YYYY-MM-DD date');
    if (since > asOf) return badRequest('since must not be after asOf');

    // --- 1. Issue ----------------------------------------------------------
    //
    // The status filter is the whole of "a `paused` contract is skipped here
    // and nowhere else": it never reaches issuance, and every step below reads
    // invoices rather than contracts, so its already-open invoices keep their
    // due dates and still count in the roster, the totals and the aging report.
    const eligible = (await this.repo.listSubscriptions({ status: ContractStatus.ACTIVE })).filter(
      (contract) =>
        contract.startDate <= asOf && (contract.endDate === null || contract.endDate > asOf),
    );

    // Idempotency is the database's, not this function's:
    // `UNIQUE (subscription_id, period_start)` decides, and the adapter returns
    // only the rows it actually created. Whatever it did not create was already
    // there — absorbed, not failed.
    const created = await this.repo.issueInvoices({ referenceDate: asOf });
    const issued: IssuedInvoiceLine[] = created.map((invoice) => ({
      invoiceId: invoice.id,
      subscriptionId: invoice.subscriptionId,
      userId: invoice.userId,
      periodStart: invoice.periodStart,
      dueDate: invoice.dueDate,
      amountMinor: invoice.amountMinor,
      currency: invoice.currency,
      // A free contract's zero-amount invoice arrives `paid` already, settled
      // by the balance rather than by a payment row this run did not write.
      status: invoice.status,
    }));
    const absorbed = Math.max(0, eligible.length - created.length);

    // --- State, read once --------------------------------------------------
    //
    // The extras ledger is *read* here and nowhere written: `ChargeReader` is
    // `listCharges` alone.
    const [allInvoices, holds, currencies, allCharges] = await Promise.all([
      this.repo.listInvoices({}),
      this.repo.listHolds(),
      this.repo.listCurrencies(),
      this.charges.listCharges({}),
    ]);

    const currencyOf = new Map(currencies.map((currency) => [currency.code, currency]));
    const holdByUser = new Map(holds.map((hold) => [hold.userId, hold]));

    // --- 2. Assert the balance cache — log, never repair --------------------
    const divergences: StatusDivergenceLine[] = [];
    for (const invoice of allInvoices) {
      // Voiding is a decision rather than an arithmetic outcome, so a void
      // invoice's status is not a cache of anything and cannot diverge.
      if (invoice.status === InvoiceStatus.VOID) continue;

      const expectedStatus =
        invoice.balanceMinor <= 0 ? InvoiceStatus.PAID : InvoiceStatus.OPEN;
      if (invoice.status === expectedStatus) continue;

      const divergence: StatusDivergenceLine = {
        invoiceId: invoice.id,
        userId: invoice.userId,
        cachedStatus: invoice.status,
        expectedStatus,
        balanceMinor: invoice.balanceMinor,
      };
      divergences.push(divergence);

      // Reported and left alone. A silent repair here would erase the evidence
      // of whatever wrote the wrong status in the first place.
      this.audit('billing.status_divergence', actorId, { ...divergence, asOf, repaired: false });
    }

    // --- 3. Remind the student ---------------------------------------------
    const recipients = new Map<string, BillingRecipient | null>();
    const recipientOf = async (userId: string): Promise<BillingRecipient | null> => {
      if (!recipients.has(userId)) {
        recipients.set(userId, await deps.directory.findRecipient(userId));
      }
      return recipients.get(userId) ?? null;
    };

    const reminders: ReminderLine[] = [];
    let mailsSent = 0;

    for (const invoice of unvoided(allInvoices).filter((i) => i.balanceMinor > 0)) {
      const triggers: Array<[ContractReminderKind, string]> = [
        ['due_date', invoice.dueDate],
        // The first day the invoice is late: `resolveStanding` counts the last
        // day of grace as still `due`, so grace lapses the day after it.
        ['grace_lapsed', addDays(invoice.dueDate, invoice.graceDays + 1)],
      ];

      for (const [kind, triggerOn] of triggers) {
        // Derived from the invoice's own dates against the window, so the
        // notice fires on exactly one run of a daily chain and needs no
        // `last_sent` column to remember that it did.
        if (triggerOn <= since || triggerOn > asOf) continue;

        const held = holdInForce(holdByUser.get(invoice.userId), asOf);
        const line: ReminderLine = {
          invoiceId: invoice.id,
          userId: invoice.userId,
          kind,
          dueDate: invoice.dueDate,
          triggerOn,
          balanceMinor: invoice.balanceMinor,
          currency: invoice.currency,
          sent: false,
          suppressedByHold: held,
        };
        reminders.push(line);

        if (held) {
          this.audit('billing.reminder_suppressed', actorId, {
            userId: line.userId,
            invoiceId: line.invoiceId,
            kind,
            reason: 'hold',
          });
          continue;
        }

        const recipient = await recipientOf(invoice.userId);
        if (recipient === null) {
          this.audit('billing.reminder_undeliverable', actorId, {
            userId: line.userId,
            invoiceId: line.invoiceId,
            kind,
            reason: 'no address',
          });
          continue;
        }

        line.sent = await this.send(
          deps,
          this.reminderMessage(kind, recipient, invoice, currencyOf.get(invoice.currency) ?? null),
          actorId,
        );
        if (line.sent) mailsSent += 1;

        this.audit('billing.reminder', actorId, {
          userId: line.userId,
          invoiceId: line.invoiceId,
          kind,
          triggerOn,
          balanceMinor: line.balanceMinor,
          currency: line.currency,
          sent: line.sent,
        });
      }
    }

    // --- 3b. Remind the student of their extras (RFC 0015 §5) ---------------
    //
    // The same two triggers and the same disjoint window as an invoice, so a
    // same-day re-run sends nothing new. **No hold is consulted**: a contract
    // hold is an arrangement about the monthly fee, not about an event.
    const liveCharges = allCharges.filter((charge) => charge.status !== ChargeStatus.VOID);
    const extrasReminders: ExtrasReminderLine[] = [];

    for (const charge of liveCharges.filter((c) => c.balanceMinor > 0)) {
      const triggers: Array<[ExtrasReminderKind, string]> = [
        ['extras_due_date', charge.dueDate],
        // The same "first late day" as an invoice: the resolver counts the last
        // day of grace as still `due`.
        ['extras_grace_lapsed', addDays(charge.dueDate, charge.graceDays + 1)],
      ];

      for (const [kind, triggerOn] of triggers) {
        if (triggerOn <= since || triggerOn > asOf) continue;

        const line: ExtrasReminderLine = {
          chargeId: charge.id,
          eventId: charge.eventId,
          description: charge.description,
          userId: charge.userId,
          kind,
          dueDate: charge.dueDate,
          triggerOn,
          balanceMinor: charge.balanceMinor,
          currency: charge.currency,
          sent: false,
        };
        extrasReminders.push(line);

        const recipient = await recipientOf(charge.userId);
        if (recipient === null) {
          this.audit('billing.extras_reminder_undeliverable', actorId, {
            userId: line.userId,
            chargeId: line.chargeId,
            eventId: line.eventId,
            kind,
            reason: 'no address',
          });
          continue;
        }

        line.sent = await this.send(
          deps,
          this.extrasReminderMessage(kind, recipient, charge, currencyOf.get(charge.currency) ?? null),
          actorId,
        );
        if (line.sent) mailsSent += 1;

        this.audit('billing.extras_reminder', actorId, {
          userId: line.userId,
          chargeId: line.chargeId,
          eventId: line.eventId,
          kind,
          triggerOn,
          balanceMinor: line.balanceMinor,
          currency: line.currency,
          sent: line.sent,
        });
      }
    }

    // --- 4. Digest the admins — crossings, never a standing list -------------
    const invoicesByUser = new Map<string, InvoiceWithBalanceRecord[]>();
    for (const invoice of unvoided(allInvoices)) push(invoicesByUser, invoice.userId, invoice);

    const crossings: StandingCrossingLine[] = [];
    const suppressedByHold: Array<{ userId: string; outstandingMinor: number }> = [];

    for (const [userId, invoices] of invoicesByUser) {
      const hold = holdByUser.get(userId);
      const holdInput = hold ? { expiresAt: hold.expiresAt } : null;
      const openInvoices = invoices.map(toStandingInvoice);

      // The same pure function the roster, the statement and the banner run.
      // Twice, against two days — the movement between them is the news.
      const before = resolveStanding({ openInvoices, hold: holdInput, today: since });
      const now = resolveStanding({ openInvoices, hold: holdInput, today: asOf });

      if (holdInForce(hold, asOf)) {
        // `hold: null` is what makes the balance beside a suppressed name the
        // real one: a hold stops the chasing, never the total.
        const unheld = resolveStanding({ openInvoices, hold: null, today: asOf });
        if (unheld.standing !== BillingStanding.GOOD) {
          suppressedByHold.push({ userId, outstandingMinor: unheld.outstandingMinor });
        }
      }

      // Only a move *into* one of the two chased states is news. A held student
      // resolves to `exempt` and is therefore never here.
      const chased =
        now.standing === BillingStanding.DUE || now.standing === BillingStanding.DELINQUENT;
      if (!chased || now.standing === before.standing) continue;

      crossings.push({
        userId,
        from: before.standing,
        to: now.standing,
        oldestOverdueDate: now.oldestOverdueDate,
        outstandingMinor: now.outstandingMinor,
        currency: invoices[0].currency,
      });
    }

    // Largest debt first, then by id so two identical runs read identically.
    crossings.sort(
      (a, b) =>
        b.outstandingMinor - a.outstandingMinor ||
        (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0),
    );

    // Extras crossings: the same "resolve twice, report the movement" rule, on
    // charges alone and with no hold. A student may cross on one rail, the
    // other, or both — and appears in each list only for its own rail.
    const chargesByUser = new Map<string, EventChargeWithBalanceRecord[]>();
    for (const charge of liveCharges) push(chargesByUser, charge.userId, charge);

    const extrasCrossings: StandingCrossingLine[] = [];
    for (const [userId, charges] of chargesByUser) {
      const before = resolveExtrasRail(charges, since);
      const now = resolveExtrasRail(charges, asOf);

      const chased =
        now.standing === BillingStanding.DUE || now.standing === BillingStanding.DELINQUENT;
      if (!chased || now.standing === before.standing) continue;

      extrasCrossings.push({
        userId,
        from: before.standing,
        to: now.standing,
        oldestOverdueDate: now.oldestOverdueDate,
        outstandingMinor: now.outstandingMinor,
        currency: charges[0].currency,
      });
    }

    extrasCrossings.sort(
      (a, b) =>
        b.outstandingMinor - a.outstandingMinor ||
        (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0),
    );

    let adminsNotified = 0;
    if (crossings.length > 0 || extrasCrossings.length > 0) {
      const digest = this.digestMessage(crossings, extrasCrossings, since, asOf, currencyOf);
      for (const admin of await deps.directory.listAdmins()) {
        if (await this.send(deps, { ...digest, to: admin.email }, actorId)) {
          mailsSent += 1;
          adminsNotified += 1;
        }
      }
      this.audit('billing.delinquency_digest', actorId, {
        asOf,
        since,
        crossings: crossings.length,
        extrasCrossings: extrasCrossings.length,
        adminsNotified,
      });
    }

    const reminderCounts = {
      contract: {
        sent: reminders.filter((r) => r.sent).length,
        suppressed: reminders.filter((r) => r.suppressedByHold).length,
        undeliverable: reminders.filter((r) => !r.sent && !r.suppressedByHold).length,
      },
      extras: {
        sent: extrasReminders.filter((r) => r.sent).length,
        // Nothing suppresses an extras notice: the rail has no hold.
        suppressed: 0,
        undeliverable: extrasReminders.filter((r) => !r.sent).length,
      },
    };

    const report: BillingRunReport = {
      asOf,
      since,
      eligibleContracts: eligible.length,
      issued,
      absorbed,
      reminders,
      crossings,
      suppressedByHold,
      divergences,
      mailsSent,
      adminsNotified,
      extrasReminders,
      extrasCrossings,
      reminderCounts,
    };

    this.audit('billing.invoice_run', actorId, {
      asOf,
      since,
      eligibleContracts: report.eligibleContracts,
      issuedCount: issued.length,
      absorbed,
      remindersSent: reminderCounts.contract.sent,
      remindersSuppressed: reminderCounts.contract.suppressed,
      crossings: crossings.length,
      extrasRemindersSent: reminderCounts.extras.sent,
      extrasRemindersUndeliverable: reminderCounts.extras.undeliverable,
      extrasCrossings: extrasCrossings.length,
      divergences: divergences.length,
      mailsSent,
      // The grep that answers "did the job ever price anything?" with a `false`.
      adjustmentsWritten: 0,
      // And the same answer for the extras ledger: the run issues no charge.
      chargeRowsWritten: 0,
    });

    return { ok: true, data: report };
  }

  /**
   * Hands one message to `IMailer`, and answers whether it left.
   *
   * A provider outage must not abort a run that has already issued invoices and
   * still has an assertion pass to make, so the failure is logged and the run
   * continues.
   */
  private async send(
    deps: BillingRunDeps,
    message: MailMessage,
    actorId: string,
  ): Promise<boolean> {
    try {
      await deps.mailer.send(message);
      return true;
    } catch (error) {
      this.audit('billing.mail_failed', actorId, {
        to: message.to,
        subject: message.subject,
        reason: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }

  /**
   * The pay line for a receivable in `currency`, or `null`. Configuration
   * only; a resolver that throws costs the line, never the run.
   */
  private payLineFor(currency: string): PayLine | null {
    try {
      const url = this.payLink(currency);
      return url ? payLine(url) : null;
    } catch {
      return null;
    }
  }

  /** The student's notice. Two of them exist and there is no third. */
  private reminderMessage(
    kind: ContractReminderKind,
    recipient: BillingRecipient,
    invoice: InvoiceWithBalanceRecord,
    currency: CurrencyRecord | null,
  ): MailMessage {
    const amount = formatAmount(invoice.balanceMinor, currency);
    const pay = this.payLineFor(invoice.currency);
    const body =
      kind === 'due_date'
        ? [
            `Hello ${recipient.name},`,
            '',
            `Your membership invoice of ${amount} is due today, ${invoice.dueDate}.`,
            'If you have already paid, please ignore this message.',
          ]
        : [
            `Hello ${recipient.name},`,
            '',
            `Your membership invoice of ${amount}, due on ${invoice.dueDate}, is now past its grace period.`,
            'Please get in touch so we can settle it together.',
          ];
    const lines = withPayLine(body, pay);

    return {
      to: recipient.email,
      subject:
        kind === 'due_date'
          ? `Your membership invoice is due today (${invoice.dueDate})`
          : `Your membership invoice is overdue (due ${invoice.dueDate})`,
      text: lines.join('\n'),
      html: asHtml(lines, pay),
    };
  }

  /**
   * The student's notice for an event charge (RFC 0015 §5). It names the event
   * from the charge's own title snapshot and never says "membership": an extra
   * is not a monthly fee.
   */
  private extrasReminderMessage(
    kind: ExtrasReminderKind,
    recipient: BillingRecipient,
    charge: EventChargeWithBalanceRecord,
    currency: CurrencyRecord | null,
  ): MailMessage {
    const amount = formatAmount(charge.balanceMinor, currency);
    const event = charge.description;
    const pay = this.payLineFor(charge.currency);
    const body =
      kind === 'extras_due_date'
        ? [
            `Hello ${recipient.name},`,
            '',
            `Your charge of ${amount} for ${event} is due today, ${charge.dueDate}.`,
            'If you have already paid, please ignore this message.',
          ]
        : [
            `Hello ${recipient.name},`,
            '',
            `Your charge of ${amount} for ${event}, due on ${charge.dueDate}, is now past its grace period.`,
            'Please get in touch so we can settle it together.',
          ];
    const lines = withPayLine(body, pay);

    return {
      to: recipient.email,
      subject:
        kind === 'extras_due_date'
          ? `Your charge for ${event} is due today (${charge.dueDate})`
          : `Your charge for ${event} is overdue (due ${charge.dueDate})`,
      text: lines.join('\n'),
      html: asHtml(lines, pay),
    };
  }

  /**
   * The admin digest. It names the movement and nothing else — a standing list
   * is the thing people learn to stop opening (RFC 0013 §3).
   *
   * Two sections, one per rail (RFC 0015 §5): a student appears in the
   * monthly-fee section only for a contract crossing and in the extras section
   * only for an extras crossing. Both sections are always printed, so "none"
   * reads as "checked" rather than "forgotten".
   */
  private digestMessage(
    crossings: StandingCrossingLine[],
    extrasCrossings: StandingCrossingLine[],
    since: string,
    asOf: string,
    currencyOf: Map<string, CurrencyRecord>,
  ): MailMessage {
    const describe = (list: StandingCrossingLine[]): string[] =>
      list.length === 0
        ? ['(none)']
        : list.map(
            (crossing) =>
              `- ${crossing.userId}: ${crossing.from} -> ${crossing.to}, ` +
              `${formatAmount(crossing.outstandingMinor, currencyOf.get(crossing.currency) ?? null)} outstanding` +
              (crossing.oldestOverdueDate ? ` (oldest due ${crossing.oldestOverdueDate})` : ''),
          );

    const lines = [
      `Billing standing changes since ${since} (as of ${asOf}):`,
      '',
      'Crossed on the monthly fee:',
      ...describe(crossings),
      '',
      'Crossed on extras:',
      ...describe(extrasCrossings),
      '',
      'Nobody has lost access: standing is reported, never enforced.',
    ];

    // Students, not crossings: one who crossed on both rails is one person.
    const students = new Set([...crossings, ...extrasCrossings].map((c) => c.userId)).size;

    return {
      // Replaced per admin by the caller.
      to: '',
      subject: `${students} student${students === 1 ? '' : 's'} changed billing standing`,
      text: lines.join('\n'),
      html: asHtml(lines),
    };
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  /**
   * One structured line per mutation, always carrying the acting admin, in the
   * shape `EnrollmentService` established. This is the only record of who
   * voided an invoice.
   */
  private audit(event: string, actorId: string, payload: Record<string, unknown>): void {
    console.info(
      JSON.stringify({
        event,
        actor: actorId,
        ...payload,
        at: new Date().toISOString(),
      }),
    );
  }
}

// ---------------------------------------------------------------------------
// Wiring the run to the container — the two callers, and nothing between them
// ---------------------------------------------------------------------------

/** One page of `users.list`, and the ceiling on how many pages are walked. */
const ADMIN_PAGE_SIZE = 100;
const ADMIN_PAGE_LIMIT = 5;

/**
 * Builds the run's dependencies out of the two ports it needs.
 *
 * Typed by the ports rather than by `AppContainer`, so `billing-service.ts`
 * still imports no worker symbol, no D1 handle and no Hono type — and so the
 * container does not have to import back into a module it already imports.
 */
export function billingRunDeps(mailer: IMailer, users: IUserRepository): BillingRunDeps {
  const toRecipient = (user: Entities.Identity.User): BillingRecipient => ({
    userId: user.id,
    name: user.name,
    email: user.email,
  });

  return {
    mailer,
    directory: {
      async findRecipient(userId: string): Promise<BillingRecipient | null> {
        const user = await users.findById(userId);
        return user ? toRecipient(user) : null;
      },

      async listAdmins(): Promise<BillingRecipient[]> {
        const admins: BillingRecipient[] = [];
        // `IUserRepository` has no role-filtered listing and billing is not the
        // module that should add one, so the pages are walked and bounded: a
        // dojo is not a mailing list, and an unbounded walk inside a cron is a
        // subrequest budget waiting to be exhausted.
        for (let page = 0; page < ADMIN_PAGE_LIMIT; page += 1) {
          const batch = await users.list({
            limit: ADMIN_PAGE_SIZE,
            offset: page * ADMIN_PAGE_SIZE,
          });
          for (const user of batch) {
            if (user.status !== UserStatus.ACTIVE) continue;
            if (!user.roles.some((role) => role.name === ROLES.ADMIN)) continue;
            admins.push(toRecipient(user));
          }
          if (batch.length < ADMIN_PAGE_SIZE) break;
        }
        return admins;
      },
    },
  };
}

/**
 * Deps that resolve nobody and send nothing.
 *
 * The default for a caller constructed without a directory — a node-pool spec
 * that only wants the report. The run still issues, asserts and computes its
 * crossings; it simply has no address to mail them to.
 */
export function silentBillingRunDeps(): BillingRunDeps {
  return {
    mailer: { async send(): Promise<void> {} },
    directory: {
      async findRecipient(): Promise<BillingRecipient | null> {
        return null;
      },
      async listAdmins(): Promise<BillingRecipient[]> {
        return [];
      },
    },
  };
}

/**
 * The structural slice of `AppContainer` the scheduled run needs.
 *
 * Declared structurally rather than imported so there is no import cycle
 * between the container and the service it constructs; `AppContainer` satisfies
 * it without naming it.
 */
export interface ScheduledBillingHost {
  billing: { billingService: BillingService };
  identity: { users: IUserRepository };
  infra: { mailer: IMailer };
}

/**
 * What `scheduled` in `src/index.ts` delegates to.
 *
 * The container is built per invocation by the caller — Workers share no memory
 * between invocations, so nothing here or there may be hoisted to module scope
 * — and this function adds no rule of its own: it assembles the deps and calls
 * the same `runBillingCycle` the admin route calls.
 */
export async function runScheduledBilling(
  host: ScheduledBillingHost,
  options?: BillingRunOptions,
): Promise<ControllerResult<BillingRunReport>> {
  const result = await host.billing.billingService.runBillingCycle(
    billingRunDeps(host.infra.mailer, host.identity.users),
    options,
    SCHEDULED_BILLING_ACTOR,
  );

  if (!result.ok) {
    // A cron has nobody to return a status to, so the refusal is the log line.
    console.error(
      JSON.stringify({
        event: 'billing.invoice_run_failed',
        actor: SCHEDULED_BILLING_ACTOR,
        status: result.status,
        error: result.error,
        ...result.meta,
        at: new Date().toISOString(),
      }),
    );
  }

  return result;
}
