# Payments runbook

**Scope:** the payment gateway of [RFC 0026](../product/RFCs/0026-payment-gateway-hosted-checkout-collection-for-invoices-and-.md)
(milestone 30): hosted checkout for contract invoices and event charges, the webhook, refunds,
the hourly reconcile run and the *Payment exceptions* tab. One provider adapter ships —
**Mercado Pago** (Checkout Pro). The names `stripe`, `asaas` and `pagarme` are known to the
configuration but have no adapter: listing one is an invalid configuration.

**Provider-specific steps** — which account and application to use, where each credential is in
the provider's panel, how to test and what its answers mean — are in a page per provider:
[`payments-mercadopago.md`](./payments-mercadopago.md).

**Who runs this:** a human operator with `wrangler login` done against the Cloudflare account,
and access to the provider's panel. Setting a secret, changing a provider list, deploying and
refunding are **tier 3**: the AI assistant may open this page and fill in placeholders, it never
runs those commands — see [Never automate](#never-automate).

Placeholders: `<label>` is `arenaquest | spaziord | budo`; `<wEnv>` is the wrangler environment —
`<label>-staging` for staging, `<label>` for production; `<apiHost>` and the web origin come
from `config/labels/<label>.jsonc`.

**State today.** Every environment is `PAYMENTS_PROVIDERS = none` except **budo staging**, which
is committed as `mercadopago:pix+card` on sandbox credentials. That list reaches the Worker only
when the operator deploys it, **after** both secrets are set
([Enable a provider](#enable-a-provider-on-a-label)). Production is `none` everywhere; turning it
on is the owner's act ([Production go-live checklist](#production-go-live-checklist)).

> **What is and is not verified.** Parts of this page describe behaviour that was recorded
> against the Mercado Pago sandbox, parts are derived from the provider's published contract,
> and parts were never observed. [Verified and unverified](#verified-and-unverified) is the
> ledger of which is which. Where a step below depends on something unverified it says so.

---

## What the gateway does and does not do

- **It collects.** A student (or an admin on the student's behalf) opens a hosted checkout for
  the **full open balance** of one receivable. A confirmed payment is written on the existing
  ledger — `payments` or `event_charge_payments` — as `method = 'gateway'`, with
  `<provider>:<provider payment id>` in `external_reference`, recorded by the system actor
  `system:payment-gateway`. The ledger stays the source of truth.
- **It never gates access.** No route, page or enrollment reads a payment state. The standing
  badge, the *payment due* card and the pay line in the reminder e-mails are prompts.
- **A webhook is a trigger, never a fact.** `POST /v1/webhooks/payments/{provider}` verifies the
  delivery, then reads the payment back from the provider and acts on the **fetched** state.
  No amount, currency or status is taken from a request body.
- **No card data touches the platform.** The payer types everything on the provider's page, in
  a new tab. The platform sends the provider the payer's **e-mail and name**, the amount, a
  description (`Mensalidade <YYYY-MM>` or the event title) and the checkout id.
- **It does not** split a payment, charge a partial amount, refund partially from the admin
  console, store a provider response body, or show a configuration screen. What a label offers
  is deployment configuration.
- **The system actor** `system:payment-gateway` (status `system`) is a row in `users` that cannot log in and is invisible to the user-management
  routes. A raw `SELECT COUNT(*) FROM users` counts it.

### Surfaces

| Surface | Route | Who |
|---|---|---|
| Statement with pay options | `GET /v1/me/billing` (`payOptions`, `pendingCheckout`) | student |
| Create / reopen a checkout | `POST /v1/me/billing/checkouts` | student |
| Checkout status | `GET /v1/me/billing/checkouts/{id}` | student |
| Checkout on behalf | `POST /v1/admin/billing/invoices/{id}/checkouts`, `POST /v1/admin/billing/charges/{id}/checkouts` | admin |
| Refund (a gateway row) | `POST /v1/admin/billing/payments/{id}/reverse`, `POST /v1/admin/billing/charge-payments/{id}/reverse` | admin |
| Reconcile now | `POST /v1/admin/billing/payments/reconcile` | admin |
| Exceptions | `GET /v1/admin/billing/payments/exceptions`, `POST /v1/admin/billing/payments/exceptions/dismiss` | admin |
| Webhook | `POST /v1/webhooks/payments/{provider}` | anonymous, signed |
| Job health | `GET /v1/admin/ops/health`, `GET /v1/admin/ops/job-runs?job=reconcile_payments` | admin |

Every admin route above is `admin` only (`content_creator`, `tutor` and `student` get `403`).

### What each state of the configuration answers

| Configuration | Student / admin checkout routes | Webhook | Manual reconcile | Statement | Reminder e-mails |
|---|---|---|---|---|---|
| `none` (or the var absent) | `404 NotFound` | `404` | `404`, nothing recorded | `payOptions: []` — no *Pay* | no pay line |
| valid list | work | verifies | runs | lists the offering providers | pay line when a method settles the receivable's currency |
| **invalid** (bad list, missing secret, bad key-mode value) | `500 PAYMENTS_CONFIG_INVALID` | `500 PAYMENTS_CONFIG_INVALID` | `500`, a **failed** run recorded | `payOptions: []` — *Pay* disappears silently | pay line silently dropped |

An invalid configuration is never a quiet `none`. Its loud signals are the `500` on the payment
routes and **one failed `reconcile_payments` run per hour** until it is fixed. The exceptions
list reads the database only, so it answers in all three states.

---

## Configuration reference

### Variables (per label × environment, in `apps/api/wrangler.jsonc` → `env.<wEnv>.vars`)

| Name | Values | Meaning |
|---|---|---|
| `PAYMENTS_PROVIDERS` | `none` (default; an absent var means the same) or a list | which providers are bound and which methods each offers |
| `PAYMENTS_KEY_MODE` | `test` (default) or `live` | a **declaration** of which kind of credentials the operator installed in this environment |

**List grammar** (`apps/api/src/core/payments/config.ts`):

```text
none                            payments off
mercadopago:pix+card            one provider, two methods, one hosted page
mercadopago:card                one provider, one method
mercadopago:                    retired: still bound, offers nothing new
mercadopago:pix,stripe:card     two providers (needs an adapter for each — today only mercadopago has one)
```

Entries are comma-separated, methods `+`-separated, over the methods `pix`, `card`, `boleto`.
Whitespace is ignored. Names are **lower case and matched exactly** — `MercadoPago:pix` and
`NONE` are refused. A present but blank value is invalid; write `none`.

The rules, each with the `reason` that appears in the Worker log (`payments.config_invalid`) and
in a failed run's error:

| Reason | Rule broken |
|---|---|
| `malformed_list` | blank value, or an entry that is not `provider:method+method` |
| `unknown_provider` · `duplicate_provider` | a provider is unknown, or listed twice |
| `unknown_method` | a method is not `pix` / `card` / `boleto` |
| `method_offered_twice` | one method offered by two providers, or repeated inside one entry |
| `method_not_supported` | the provider cannot settle that method in BRL |
| `no_adapter` | the Worker has no adapter for the provider (anything but `mercadopago` today) |
| `missing_secret` | a listed provider — a retired one included — lacks either secret |
| `invalid_key_mode` | `PAYMENTS_KEY_MODE` is present and neither `test` nor `live` |

`invalid_key_mode` is checked first, so it makes the configuration invalid **even on a `none`
label**.

### Secrets (per label × environment × bound provider)

| Name | What it is |
|---|---|
| `PAYMENTS_MERCADOPAGO_SECRET_KEY` | the Mercado Pago application's **access token** (server side) |
| `PAYMENTS_MERCADOPAGO_WEBHOOK_SECRET` | the application's **webhook signing secret** |

The Worker reads a secret only to learn that it is present; nothing inspects its shape. The
command that sets one prompts for the value in the terminal (hidden input) — the value never
reaches argv, a file, a log line or this repository:

```bash
bash scripts/create-secrets.sh PAYMENTS_MERCADOPAGO_SECRET_KEY     --env <wEnv>
bash scripts/create-secrets.sh PAYMENTS_MERCADOPAGO_WEBHOOK_SECRET --env <wEnv>
```

Provisioning (`make set-new-label`) never writes either; it only reports them by name.

### Key mode is a declaration — nothing checks it

**No code can tell a sandbox key from a live one.** A Mercado Pago *test user's* credentials
start with `APP_USR-`, exactly like production credentials. The Worker, the deploy CLI and
`infra-check` validate only the *value* of `PAYMENTS_KEY_MODE`.

- A wrong **value** is loud: `500 PAYMENTS_CONFIG_INVALID` and a failed run every hour.
- **A wrong *key* is silent.** A production access token on a staging Worker would collect real
  money and nothing would say so.

So the operator checks by hand, per label and environment, before deploying a list:

1. which Mercado Pago account and application the access token was copied from — staging and
   previews: a **test user's** application; production: the real seller's;
2. that `PAYMENTS_KEY_MODE` in `env.<wEnv>.vars` says the same (`test` / `live`);
3. that `make infra-check-<staging|production> LABEL=<label>` prints
   `Declared, not verified: PAYMENTS_KEY_MODE = <value>` with the expected value.

What a running Worker believes is readable in two places: `keyMode` on the manual reconcile
answer (the *Declared key mode* line in the console) and the integer `keyModeLive` (`0`/`1`) in
`job_runs.summary` of each `reconcile_payments` run.

### What `infra-check` shows

```bash
make infra-check-staging    LABEL=<label>     # JSON=1 for the machine-readable report
make infra-check-production LABEL=<label>
```

Read-only. It reads the **committed** `apps/api/wrangler.jsonc`, not the deployed Worker: for
each provider named in `env.<wEnv>.vars.PAYMENTS_PROVIDERS` it lists both secrets under
`api-secrets` as `set`, `not set` (with the `create-secrets.sh` fix command) or `unknown` (no
Cloudflare credentials in the shell). Under the checklist it prints what it cannot verify — the
webhook reminder for each bound provider and the declared key mode. Neither changes the exit
code (`0` ok · `1` a gap · `2` unknown). On a `none` label it names no payment secret.

The deploy CLI's own preflight does **not** know about `PAYMENTS_PROVIDERS` (it resolves from
the label profile, and the list lives only in `wrangler.jsonc`), so it does not stop a deploy
whose provider secrets are missing. **Run `infra-check` before every deploy that carries a
bound list.**

### The notification (webhook) URL

Every checkout tells Mercado Pago where to notify: the adapter sends `notification_url` on the
preference, built from the **origin of the API request that created the checkout** —
`<origin>/v1/webhooks/payments/mercadopago`. One provider application can therefore serve
staging, previews and production: each is notified at the API that created the checkout. A
loopback origin (`localhost`, `127.0.0.0/8`, `[::1]`) is never sent; the provider then falls
back to whatever URL is registered in its panel, if any.

Consequences:

- Registering a URL in the provider panel is **optional** for Mercado Pago as far as the code
  is concerned. The **signing secret is not optional**: the application must have webhooks
  configured so a secret exists, and that secret must be on every Worker that binds the
  provider.
- The URL follows the host the web app calls. If a label's web is built against another API
  host than `<apiHost>`, deliveries go to that host.
- **Unverified:** no preference carrying `notification_url` has been sent to the provider yet,
  and it is not known whether a delivery to a per-preference URL is signed with the
  application's webhook secret. If it is not, every delivery answers `401`, nothing is
  written, and payments land only through the hourly reconcile run. The fallback is to
  register `https://<apiHost>/v1/webhooks/payments/mercadopago` in the panel (test mode for a
  sandbox application). The [staging walk](#staging-walk-budo) settles this.

### Web origin (`WEB_BASE_URL`)

The return URLs of a checkout are `${WEB_BASE_URL}/settings/billing?checkout=<id>&outcome=success|cancel`
and the reminder e-mails link to `${WEB_BASE_URL}/settings/billing`. `WEB_BASE_URL` must be the
label's real web origin in that environment; an unset var would send payers and mail readers to
`http://localhost:3000`.

---

## Enable a provider on a label

The order matters: **secrets first, list second.** A deployed list naming a provider whose
secrets are absent makes every payment route answer `500 PAYMENTS_CONFIG_INVALID`.

1. **In the provider panel** (Mercado Pago → *Your integrations* → the application; wording of
   the panel may differ):
   - copy the application's **access token** — for staging, from a *test user's* application
     (see [Verified and unverified](#verified-and-unverified) for what test credentials can and
     cannot do);
   - configure **Webhooks** so a signing secret exists, subscribe the **Payments** topic (the
     adapter acts on `type = payment`; every other topic is verified and ignored), and copy the
     secret. When the panel asks for a URL, give
     `https://<apiHost>/v1/webhooks/payments/mercadopago`;
   - production only: make sure the seller account has a **Pix key** if `pix` is offered.
2. **Set both secrets** on the Worker (each command prompts for the value):

   ```bash
   bash scripts/create-secrets.sh PAYMENTS_MERCADOPAGO_SECRET_KEY     --env <wEnv>
   bash scripts/create-secrets.sh PAYMENTS_MERCADOPAGO_WEBHOOK_SECRET --env <wEnv>
   ```

3. **Write the list** in `apps/api/wrangler.jsonc` → `env.<wEnv>.vars`: `PAYMENTS_PROVIDERS`
   and `PAYMENTS_KEY_MODE`. Run `make cf-typegen` and commit both files through a reviewed PR.
4. **Check:** `make infra-check-<staging|production> LABEL=<label>` shows both secrets `set`
   and the declared key mode you expect. Do the three key-mode checks above.
5. **Schema:** the build needs migration `0034_create_payment_gateway.sql` in its final shape
   (see [Migration 0034](#migration-0034-was-edited-in-place)).
6. **Deploy:**

   ```bash
   node scripts/cloudflare/deploy.mjs --label <label> -e staging --scope all
   node scripts/cloudflare/deploy.mjs --label <label> -e production --scope all   # confirms
   ```

7. **Verify:** as an admin open *Admin → Billing → Payment exceptions* and press *Run
   reconcile now*. *Reconcile finished* with *Declared key mode: test|live* means the
   configuration is valid; *Online payments are misconfigured* means it is not — read the
   reason in `GET /v1/admin/ops/job-runs?job=reconcile_payments` (`error`). A student with an
   open invoice now sees *Pay* on `/settings/billing` and the *payment due* card on
   `/dashboard`.

---

## Disable, retire and roll back

**Retire first, unbind later.** An entry with no method — `mercadopago:` — keeps the provider
bound while offering nothing new: its webhook still verifies, its past payments can still be
refunded, the reconcile run can still ask it about open checkouts, and *Pay* disappears. Both
secrets must stay on the Worker.

Dropping the entry outright (or going to `none`) while that provider still has business open:

- its webhook answers `404`;
- refunding one of its payments answers `409 PAYMENTS_PROVIDER_NOT_ENABLED`;
- on a list that still binds another provider, its open checkouts are expired by the next run
  without being asked about, counted as `unreachable`, and that run is recorded **failed**;
- on `none` the reconcile run does not run at all, so open checkouts stay `open` in the
  database and a payment made on one is never landed.

Procedure:

1. Change the entry to `mercadopago:` and deploy. Keep it for as long as that provider's
   payments can still be paid (24 h checkout lifetime; a boleto keeps its own later due date),
   refunded or disputed.
2. Watch *Run reconcile now*: *Checkouts due* reaching `0` means the open checkouts drained.
3. Only then remove the entry (or write `none`), deploy, and — if nothing else needs them —
   delete the two secrets (`pnpm --filter api exec wrangler secret delete <NAME> --env <wEnv>`).

**Emergency rollback to `none`.** Set `PAYMENTS_PROVIDERS` to `none` in `env.<wEnv>.vars`,
deploy the API (`--scope api`). *Pay* disappears, the checkout routes and the webhook answer
`404`. Nothing on the ledger changes. What you give up until a provider is bound again:
payments already made on an open checkout are not landed, deliveries bounce (`404`; the provider
retries on its own schedule), and gateway rows cannot be refunded from the console. Prefer the
retired entry unless the provider itself is the problem.

---

## Rotating secrets

Both rotations are a `secret put` on the Worker; a secret change takes effect without a deploy.

**Webhook signing secret.** Generate the new secret in the provider panel, then immediately:

```bash
bash scripts/create-secrets.sh PAYMENTS_MERCADOPAGO_WEBHOOK_SECRET --env <wEnv>
```

There is one secret per Worker, so deliveries signed with the other one are refused (`401`,
nothing written) for the minutes in between. Nothing is lost: the provider redelivers, and the
hourly run finds every paid checkout by its reference whether or not a delivery ever verified.
Afterwards check the Worker log for `payments.webhook_rejected` lines stopping
(`pnpm --filter api exec wrangler tail --env <wEnv>`).

**Access token (secret key).** Renew it in the panel, then:

```bash
bash scripts/create-secrets.sh PAYMENTS_MERCADOPAGO_SECRET_KEY --env <wEnv>
```

While the Worker holds a revoked token, creating a checkout answers `502 PAYMENTS_PROVIDER_ERROR`
(the row is closed `failed`), a delivery answers `503 PAYMENTS_EVENT_FAILED` (redelivered later)
and refunds are refused; the reconcile run counts `checkoutErrors`. All recover once the new
token is set. Confirm with *Run reconcile now*.

---

## The exceptions tab

*Admin → Billing → Payment exceptions* (PT: *Exceções de pagamento*) lists everything a provider
reported that could not be settled by itself, oldest first. **An empty list is the normal
state.** The amber badge on the tab is the whole admin alert of this version — there is no
e-mail or push — and it is refreshed when the console is opened.

Each row leaves the list in one of three ways: *Match by hand* (*Conciliar manualmente*),
*Refund* (*Estornar*) or *Dismiss* (*Dispensar*). **Dismissal is not deletion:** the note, the
admin and the time are stored and logged (`payments.exception_dismissed`); it changes no
status, outcome or ledger row, and there is no un-dismiss.

| Kind (EN / PT) | What it is | Likely cause | Action |
|---|---|---|---|
| *Orphan payment* / *Pagamento órfão* | a verified notification about a payment that names no checkout created here | a payment made on the same provider account outside the platform; another environment sharing the application | open the provider panel from the row, read the payer and the amount there (the tab shows neither), then *Match by hand* typing the amount the provider shows, **or** refund at the provider and *Dismiss* with a note |
| *Mismatch* / *Divergência* | a payment arrived for this checkout but does not fit it — another currency, or the ledger refused it (the receivable is void, or gone). Nothing was recorded | the invoice was voided while the checkout was open | expect **two rows** for one checkout (the notification and the checkout); resolving one leaves the other. Match by hand onto the right receivable, or refund at the provider; dismiss both |
| *Processing failed* / *Falha no processamento* | the notification could not be processed (`processing failed (<ErrorClass>)`) | the provider was unreachable or timed out; an expired access token | nothing for the first hours — the hourly run retries for 72 h and *Run reconcile now* forces a retry. Act when *Attempts* keeps growing |
| *Not processed* / *Não processado* | a notification stored more than an hour ago that never finished | the Worker died mid-request | same as above |
| *Dispute* / *Contestação* | the payer contested the payment (chargeback) | — | see [Disputes and the hold](#disputes-and-the-hold) |

Notes that prevent surprises:

- **A refund made at the provider for a payment that never landed arrives as another orphan** —
  dismiss that row too.
- The amount on a row is *what the checkout asked for*, never what the provider captured; an
  orphan shows no figure at all.
- Mercado Pago rows show the payment id **without a link** (no per-payment panel URL is
  pinned): the row says to look the id up in the provider's panel.
- *Match by hand* records through the ordinary payment form with method *Online* and the
  provider id; if that payment is already on the ledger the form says so and offers the
  dismissal instead. If the payment is recorded but the automatic dismissal fails, an amber
  notice says so — dismiss the row by hand.

---

## Refunds

A refund is the ordinary *Refund* on a ledger row whose method is *Online*. The console shows a
confirmation ("this asks the provider to return … to the student"). It is always the **full**
amount of that payment. Outcomes of the request:

| Answer | Meaning | What to do |
|---|---|---|
| `200` + the reversal row | the provider returned the money and the reversal is on the ledger (`<provider>:<refund id>`, recorded by the admin). Repeating the request returns the same row | nothing |
| `409 PAYMENTS_REFUND_REFUSED` | the provider refused, does not know the payment, or already holds a **partial** refund for it. Nothing was written, nothing was requested twice | read the payment in the provider panel; a partial refund made there already landed as its own row |
| `503 PAYMENTS_PROVIDER_BUSY` | the provider said "not now" (rate limit, 5xx, timeout, network) on the read or on the refund call. Nothing was written | *Try again* after a few seconds. The repeat starts by reading the payment, so a refund the provider accepted before timing out is found and recorded, never requested twice. Mercado Pago rate-limits refunds fired back to back |
| `503 PAYMENTS_REFUND_UNRECORDED` (`refundId` in the body) | **accepted but not recorded:** the money **was** returned and the reversal row is not on the ledger yet | this is **not** a failed refund. Press *Try again* — the same request completes the record. Do not refund at the provider. If it keeps failing, the provider's own refund notification records it as *Refund made at the provider*; verify a refund row appears |
| `502 PAYMENTS_PROVIDER_ERROR` | the provider could not be read; **no refund was requested** | retry later |
| `409 PAYMENTS_PROVIDER_NOT_ENABLED` | the row's provider is not bound on this label | bind it again (a retired entry is enough) |
| `409 Conflict` | the row is itself a refund, or is already reversed | nothing |
| `500 PAYMENTS_CONFIG_INVALID` | the configuration is invalid | fix the configuration |

A refund made **in the provider's panel** needs nothing here: the notification (or the
reconcile run) lands it as *Refund made at the provider*, partial or full.

---

## Disputes and the hold

When a provider reports a payment as disputed, the checkout is listed as *Dispute* and — for a
**contract invoice** only — the system actor raises a standing hold on the student with the
reason `payment under dispute` (an existing hold is left untouched). Event charges raise no
hold.

**Mercado Pago: the hold is released by hand.** The adapter turns a charged-back payment into
*opened* only; it never reports *won* or *lost*, so the hold is never released and no
lost-dispute row is booked automatically. Follow the dispute in the provider panel, then:

1. clear the hold in *Admin → Billing* (*Clear hold* on the student's row;
   `DELETE /v1/admin/billing/holds/{userId}`);
2. *Dismiss* the dispute row with a note saying how it ended.

**Open item — a lost chargeback.** The money left through the provider, but the ledger still
shows the payment. There is no verified procedure for booking that loss: the console's *Refund*
would ask the provider to return the money a second time, and how Mercado Pago reports a lost
chargeback (a `refunds[]` entry or only a status) was never observed. Decide the ledger entry
with the owner when it first happens, and record what the provider showed.

Known limitation: a student with two contract payments under dispute at once has one hold.

---

## The reconcile run

`reconcile_payments` is the safety net behind the webhook
(`apps/api/src/jobs/reconcile-payments.ts`).

**Schedule.** Its own Cron Trigger, `17 * * * *` (minute 17 of every hour, UTC), beside the
daily `0 6 * * *`. `triggers` is top-level in `wrangler.jsonc`, so it fires on every label and
environment. On `none` it returns before its first query and records nothing; with a bound
provider it records one `job_runs` row per run; with an invalid configuration it records one
**failed** row per hour.

**What a run does**, each step bounded:

1. **Confirms checkouts — at most 25 provider calls** (one search by reference each). Due are
   `open` checkouts past their expiry, `open` checkouts older than 30 minutes, and checkouts
   closed without being asked (one final ask). A payment the provider holds is landed exactly
   as the webhook would; otherwise a checkout past expiry becomes `expired` and a younger one
   stays `open`. Two cases cost no call: an `open` checkout with no provider session after 30
   minutes is closed `failed` (*abandoned*); a checkout on a provider no longer bound is
   expired (*unreachable*).
2. **Retries unsettled notifications — at most 10**: `failed` or `received` rows between 15
   minutes and 72 hours old, fewest attempts first.
3. **Counts stale exceptions** — orphans and mismatches older than 7 days, not dismissed.
   Nothing is deleted.

Each provider call has a 10-second bound. So a payment whose webhook was lost lands on the first
run after its checkout is 30 minutes old — within about 90 minutes of *Pay* when the backlog
fits the cap.

**Run it by hand.** *Admin → Billing → Payment exceptions → Run reconcile now* (PT: *Conciliar
agora*), or `POST /v1/admin/billing/payments/reconcile` (admin, no body). Same job, same caps,
recorded with `trigger = manual`. The answer is `200 { status, error, keyMode, summary }` —
**a failed run is still `200`**; read `status`.

**Summary fields** (`summary` on the route, `job_runs.summary` on the row — counts only):

| Field | Console label (*All counts*) | Meaning |
|---|---|---|
| `checkoutsDue` | Checkouts due | due when the run started |
| `checkoutsAsked` | Checkouts asked at the provider | provider calls made (≤ 25) |
| `landed` | Payments landed | payments found whose checkout is now `paid` |
| `expired` | Checkouts expired | closed `expired`, nothing paid |
| `stillOpen` | Checkouts still open | asked, nothing paid, not yet expired |
| `abandoned` | Checkouts abandoned (no provider session) | closed `failed`, no call |
| `unreachable` | Checkouts on a provider no longer bound | expired without a call — **non-zero fails the run** |
| `mismatched` | Checkouts with a mismatch | a payment found that does not fit; now on the exceptions list |
| `checkoutErrors` | Checkouts the provider could not answer for | provider or landing failed; asked again next run |
| `checkoutsDeferred` | Checkouts left for the next run | due and not handled |
| `eventsDue` | Notifications due | unsettled notifications due |
| `eventsRetried` | Notifications retried | processed again (≤ 10) |
| `eventsSettled` | Notifications settled | of those, reached a final outcome |
| `eventsFailed` | Notifications that failed again | of those, failed again |
| `eventsDeferred` | Notifications left for the next run | due and not retried |
| `staleOrphans` | Orphans older than 7 days | not dismissed |
| `staleMismatches` | Mismatches older than 7 days | not dismissed (a webhook mismatch counted once) |
| `keyModeLive` | *(row only; the console shows "Declared key mode")* | `1` = declared `live`, `0` = `test`; absent on an invalid configuration |

The seven headline tiles are: *Checkouts confirmed* = `checkoutsAsked`; *Payments landed*;
*Checkouts expired*; *Left for the next run* = `checkoutsDeferred + eventsDeferred`;
*Notifications retried*; *Exceptions older than 7 days* = `staleOrphans + staleMismatches`;
*Unreachable*.

**What `failed` means.** Exactly two things, both written in the row's `error`:

- `PAYMENTS_CONFIG_INVALID: <reason> (<detail>)` — the configuration is invalid; no step ran,
  nothing was asked of a provider. Fix the list, the secret or the key-mode value.
- `<n> checkout(s) on a provider that is no longer bound were expired without being asked about`
  — a provider was unbound with checkouts still open. Bind it again as a retired entry: a
  payment made on one of those checkouts then still lands when its notification arrives (an
  `expired` checkout accepts a late payment).

`checkoutErrors`, `eventsFailed`, deferred and stale counts never fail a run. A growing
*Left for the next run* means the tenant outgrew the caps (named constants in the job).

**Reading runs.** `GET /v1/admin/ops/health` lists `reconcile_payments` with its last run;
`GET /v1/admin/ops/job-runs?job=reconcile_payments` lists the rows. The `aq-mcp` `job_runs`
tool does not know this job name yet. Read-only SQL, when needed:

```bash
pnpm --filter api exec wrangler d1 execute <label>-db-staging --env <label>-staging --remote \
  --command "SELECT started_at, trigger, status, summary, error FROM job_runs WHERE job = 'reconcile_payments' ORDER BY started_at DESC LIMIT 5"
```

### Cron Trigger allowance — confirmed

Each label × environment Worker carries **two** cron expressions (six Workers, twelve
triggers). Read from the account on 2026-12-11: the plan is **Workers Paid** — 1,000 Cron
Triggers per account, 15 minutes of CPU for a trigger with an interval of one hour or more,
10,000 subrequests per invocation. Before the upgrade the account was on Workers Free
(5 triggers, 10 ms CPU, 50 external subrequests), which could not carry the twelve.
On budo staging the hourly run completed 211 times in a row with status `ok` between
2026-12-03 and 2026-12-11.

---

## Reminder e-mails

The four billing reminders (contract and extras, due date and grace lapsed) carry one extra line
while a bound provider offers a method that settles the receivable's currency:

```text
You can pay online from your statement: <WEB_BASE_URL>/settings/billing
```

The link is the statement page — login required, never a checkout, never a provider URL. The
reminders, and so this line, exist in English only. An invalid configuration, `none`, or a
retired-only list drops the line silently.

---

## Previews

A candidate preview (`make deploy-preview-staging`) is a separate Worker deployment on the
label's **staging data**. It holds none of the staging Worker's secrets.

**As committed, a preview runs with payments off.** The `previews.vars` block of every label
carries no `PAYMENTS_PROVIDERS`, so a preview has an empty registry: no *Pay*, checkout routes
and webhook `404`. Rows written by the staging Worker (checkouts, gateway payments, exceptions)
are still visible on a preview, because the data is shared.

**The owner's intent is that previews use the sandbox credentials too. That is not possible
yet.** The deploy CLI builds a preview's secrets file from the secrets it considers active for
the label **profile**; `PAYMENTS_PROVIDERS` lives only in `wrangler.jsonc`, so the two provider
secrets are never on that list and `AQ_PREVIEW_PAYMENTS_MERCADOPAGO_SECRET_KEY` /
`AQ_PREVIEW_PAYMENTS_MERCADOPAGO_WEBHOOK_SECRET` exported in the shell are **ignored**
(a `--dry-run` shows the names the file will carry). Adding the list to `previews.vars` today
would therefore make every payment route of every preview answer `500 PAYMENTS_CONFIG_INVALID`.
What it takes, as a follow-up change to `scripts/deploy/core.mjs`: resolve the preview's secret
list against the committed `previews.vars`, then add the two vars to the label's preview block.

Once that exists, two gaps remain and should be expected:

- **Return URL.** `previews.vars.WEB_BASE_URL` is the *staging* web origin, so the payer comes
  back to the staging web, not to the preview's Pages branch — a different login (each preview
  signs its own tokens). The payment still lands; the confirmation is read on whichever web the
  payer is logged in to. The reminder link has the same property.
- **Deliveries.** The notification URL is the preview's own `workers.dev` origin; whether the
  provider delivers there and signs with the application's secret is unverified, like every
  per-preference URL. The staging Worker's hourly run would land a preview's payment anyway
  (shared database, same provider account).

---

## Verified and unverified

What was observed on the Mercado Pago sandbox (a test seller, site `MLB`, payments made in a
browser by a test buyer) and what was not. Fixtures under
`apps/api/test/fixtures/mercadopago/` follow the same split: a file named `derived-…` was
never observed.

**Recorded on the sandbox**

- Creating a preference (Checkout Pro) for `card`, `pix+boleto` and all three methods; the
  hosted page URL; the expiry echoed back.
- Payments read back: approved by **account balance** (`account_money`), approved by credit
  card, a pending boleto, a rejected card, a card payment in process, two payments on one
  reference.
- Finding a checkout's payments by reference (one call per checkout).
- Refunds: a partial refund, the same idempotency key returning the **same** refund, the rest
  of the balance, a refund above what is left (refused), the back-to-back rate limit (`429`).
- Preferences are **not** idempotent at the provider: a retried creation opens a second hosted
  page. Harmless — both carry the same reference.

**Observed on budo staging (2026-12-17, the [walk record](#walk-record--budo-staging-2026-12-17))**

- **Signed webhook deliveries**: a `payment` notification sent to the per-checkout
  `notification_url` verified with the application's signing secret and landed the payment in
  about two seconds. `merchant_order` notifications arrive around it and settle `ignored`.
- A refund made in the app is followed by further `payment` notifications for the same
  payment; they settle `duplicate`.
- A balance payment and a credit-card payment (a saved test card, buyer logged in) end to end.

**Derived from the provider's published contract — never observed**

- **Pix**: the hosted page never offers Pix in test mode. An approved or pending Pix payment
  has never been read; it is first seen on the production go-live check.
- **Chargebacks** in any state, cancelled and expired payments, a refund of a card payment.
- The raw signed deliveries were not captured, so the `derived-webhook-*` fixtures stand.
- Whether a panel-registered URL is notified *in addition to* the per-checkout one.
- Anything with a `TEST-` prefixed key.

**Known limits of the test account**

- **Card refunds are refused** through the API with the test seller's credentials (`401`
  "unauthorized use of live credentials"); the refund of the balance payment worked. On staging
  a card refund may therefore answer `409 PAYMENTS_REFUND_REFUSED` for a reason that says
  nothing about production.
- The provider's payment API refuses direct payment creation with these credentials: a payment
  can only be made on the hosted page, in a browser, logged in as a **test buyer**.
- **A payer can always pay with their Mercado Pago balance**, whatever the label offers. It
  lands as *Online* with the label `account_money` (method `other`).
- Cards are charged in **one instalment**.
- `live_mode` is `true` on every payment of the test account — it proves nothing about the
  key mode.

**Run end to end on a deployed environment:** budo staging, on 2026-12-17 — the student flow,
the admin ledger, the refund, the reconcile run, the invalid-configuration answers and the
reminder line. What that run did not cover is listed in the walk record.

---

## Migration 0034 was edited in place

`apps/api/migrations/0034_create_payment_gateway.sql` gained two nullable columns
(`gateway_checkouts.paid_method`, `paid_method_label`) after it was first written, before it
reached `main`. A database that applied the **earlier** shape will not get them from
`migrations apply` (the migration is already recorded) and the code fails on the first paid
checkout.

- **Local replica:** `make db-reset-local`.
- **A staging D1 that already applied 0034** (an earlier preview of this candidate):
  `make db-reset-staging LABEL=<label>` (disposable staging; it prints the Time Travel restore
  command first), or add the two columns by hand.
- **To know which case you are in** (read-only):

  ```bash
  pnpm --filter api exec wrangler d1 execute <label>-db-staging --env <label>-staging --remote \
    --command "PRAGMA table_info(gateway_checkouts)"
  ```

  No such table: the deploy will apply 0034 in its final shape. The table with `paid_method`
  and `paid_method_label`: fine. The table without them: reset or add them.

**It was also renumbered.** The file was `0033_create_payment_gateway.sql` until `main` took
`0033` for another migration; it is `0034` since the candidate was brought up to date. A
database that recorded the old name (budo staging did, on the first walk deploy) is offered
`0034` again by `migrations apply`. That is harmless: every statement is re-runnable
(`IF NOT EXISTS`, `INSERT OR IGNORE`, and the `job_runs` rebuild copies its rows), so the
second application changes nothing and only adds the `0034` row beside the stale `0033` one.
No reset is needed, and no production database ever applied the old name.

Once 0034 is on `main` it is frozen; any later change is a new migration.

---

## Local recipe with the sandbox

Local development runs with `PAYMENTS_PROVIDERS = none` unless you opt in. To try the sandbox:

1. `make db-reset-local` (migration 0034, see above).
2. In `apps/api/.dev.vars` (gitignored — never commit it):

   ```dotenv
   PAYMENTS_PROVIDERS=mercadopago:pix+card
   PAYMENTS_KEY_MODE=test
   PAYMENTS_MERCADOPAGO_SECRET_KEY=<the test application's access token>
   PAYMENTS_MERCADOPAGO_WEBHOOK_SECRET=<its webhook secret, or any non-empty placeholder>
   ```

3. `make dev`, log in as a seeded student with an open invoice, open `/settings/billing`,
   press *Pay*, and pay on the hosted page **in a browser logged in as a test buyer**.
4. **No notification reaches loopback.** The adapter does not send a `notification_url` for a
   local origin, so the payment lands through the reconcile run: as an admin press *Run
   reconcile now* once the checkout is **30 minutes old** (younger checkouts are not asked
   about). The return page will say the payment is still being confirmed until then.

Not verified locally: that the provider accepts `http://localhost:3000` return URLs on a
preference, and the flow through a public tunnel (the notification URL would follow the tunnel
host the web calls the API on).

Automated tests need no credentials: the stub adapter
(`apps/api/test/adapters/payment/stub-gateway-adapter.ts`) and the recorded fixtures cover the
routes; the stub is test-only and can never be bound on a deployed Worker.

---

## Staging walk (budo)

The first end-to-end run, and the evidence for the milestone's signals. Record dates, checkout
ids' first 8 characters and run ids — **never** a secret, a token, a signed URL, a payer's
e-mail or a real person's amount; check screenshots for them.

**Before**

1. Both secrets on `api-budo-staging` — [Enable a provider](#enable-a-provider-on-a-label)
   steps 1–2 with `--env budo-staging`, from the **test user's** application.
2. `make infra-check-staging LABEL=budo` → both `PAYMENTS_MERCADOPAGO_*` secrets `set`,
   `Declared, not verified: PAYMENTS_KEY_MODE = test`. `make infra-check-staging LABEL=arenaquest`
   names no payment secret.
3. The staging D1 is in the final 0034 shape (section above).
4. Deploy: `node scripts/cloudflare/deploy.mjs --label budo -e staging --scope all`.
5. Demo data: a demo student with an open contract invoice and an open event charge
   (`make db-reset-staging LABEL=budo` reseeds the demo).

**Walk** — note the outcome of each line, including the ones that fail:

| # | Step | Expect | Settles |
|---|---|---|---|
| 1 | Admin: *Payment exceptions* → *Run reconcile now* | *Reconcile finished*, *Declared key mode: test* | configuration valid |
| 2 | Student, 390 px: `/dashboard` and `/settings/billing` | *payment due* card and *Pay* on the open invoice | S5 |
| 3 | *Pay* → hosted page opens in a new tab | the page loads for a test buyer; note which methods it offers — **is Pix there?** | preference with `notification_url` accepted; Pix |
| 4 | Pay by Pix if offered, otherwise by card (approved test card) | return to `/settings/billing`: *Confirming your payment…* → *Paid online* without a reload; the dashboard card is gone | S5, webhook |
| 5 | `wrangler tail --env budo-staging` during step 4 | a `payments.webhook_event` line with `applied`. A `payments.webhook_rejected` line instead means **deliveries to a per-checkout URL are not verifiable with this secret** — register the URL in the panel and repeat | signing of per-preference deliveries |
| 6 | Admin ledger | the row reads *Online · \<label\>*, recorded by the system actor, with the provider id (no link for Mercado Pago); the student statement shows no label | ledger |
| 7 | Pay the **event charge** by card | lands on the extras rail | card |
| 8 | Pay one receivable with the buyer's Mercado Pago balance | lands as *Online · Mercado Pago balance* | `account_money` |
| 9 | Admin: *Refund* one landed payment | `200` and a refund row; if `409 PAYMENTS_REFUND_REFUSED` on a card payment, note it (test-account limit) and refund the balance payment instead | refund |
| 10 | Two refunds back to back | the second shows the busy message and *Try again* completes it | `PAYMENTS_PROVIDER_BUSY` |
| 11 | A payment whose webhook is withheld (e.g. set the Worker's webhook secret to a wrong value before paying, restore it after the run) | delivery `401`; the first hourly run after the checkout is 30 min old reports `landed: 1`. If a provider redelivery lands it first once the secret is restored, record that instead | S4 on a real provider |
| 12 | A tampered delivery: replay a captured request with one changed character in `x-signature` | `401`, no row in `gateway_events` | S2 |
| 13 | Is a panel-registered URL *also* notified when the preference names its own? | either answer is fine; a double delivery settles `duplicate` | to know |
| 14 | Capture the raw signed deliveries (query string, `x-signature`, `x-request-id`, body) of one payment | they replace the `derived-webhook-*` fixtures, scrubbed | fixtures |
| 15 | S7: deploy the API with `PAYMENTS_KEY_MODE` set to an invalid value (a local, uncommitted edit), then restore and redeploy | checkout route `500 PAYMENTS_CONFIG_INVALID`, a failed `reconcile_payments` run; after the restore, the run reports `test` | S7 |
| 16 | With a demo invoice due that day, run billing (`POST /v1/admin/billing/invoices/run`) and read the reminder in `wrangler tail` (the staging mail driver is `console`) | the pay line with the staging web origin | reminder line |

Read-only checks on the staging D1:

```bash
pnpm --filter api exec wrangler d1 execute budo-db-staging --env budo-staging --remote \
  --command "SELECT method, external_reference, recorded_by, amount_minor, paid_at FROM payments WHERE method = 'gateway' ORDER BY recorded_at DESC LIMIT 5"
pnpm --filter api exec wrangler d1 execute budo-db-staging --env budo-staging --remote \
  --command "SELECT status, COUNT(*) AS n FROM gateway_checkouts GROUP BY status"
pnpm --filter api exec wrangler d1 execute budo-db-staging --env budo-staging --remote \
  --command "SELECT type, outcome, attempts, COUNT(*) AS n FROM gateway_events GROUP BY type, outcome, attempts"
```

### Walk record — budo staging, 2026-12-17

Run against the candidate (API on `api-staging.taibudo.com`, web on
`budo-web-staging.pages.dev`), the test seller's application, payments made by the owner as
the test buyer.

| # | Outcome |
|---|---|
| 1 | **Passed.** Manual reconcile `ok`, *Declared key mode: test*. |
| 2 | **Passed.** At 390 px the dashboard card and *Pagar* on the open invoice (R$ 150,00). |
| 3 | **Passed after a fix on the provider side.** The first attempts answered `502`: the Worker held the token of an application on the owner's real account (`403 PA_UNAUTHORIZED_RESULT_FROM_POLICIES`). With the test seller's application the page opens. **Pix is not offered** in test mode. |
| 4 | **Passed, not by Pix.** Paid with the buyer's balance; the invoice read *Pago online*. The owner's browser came back **logged out** (staging's web and API are different sites, so the session cookie is third-party); after login the app now returns to the confirmation. Not expected in production, where both hosts are on one site — to confirm there. |
| 5 | **Passed.** `payment` delivery `applied` on the first attempt, two seconds after the payment. Read from `gateway_events`, not from a log capture. |
| 6 | **Passed.** Ledger rows `method = gateway`, reference `mercadopago:<id>`, recorded by the system actor. |
| 7 | **Not run** — event charge on the extras rail. A second **contract** invoice was paid by credit card (saved test card) and landed as `card` · `credit_card/master`. |
| 8 | **Passed.** Balance payment landed as `other` · `account_money`. |
| 9 | **Passed.** Refund of the balance payment: a reversal row carrying the refund id, the invoice back to *open*. The card payment's refund was refused (*O Mercado Pago recusou o reembolso*), the known limit of the test account; nothing was written. |
| 10 | **Not run** — two refunds back to back. |
| 11 | **Not run** — a withheld webhook landed by the hourly run. Deferred to the production check. |
| 12 | **Passed in part.** Unsigned deliveries answer `401` and leave no row in `gateway_events`; a captured delivery was not replayed with a changed signature. |
| 13 | **Not determined.** |
| 14 | **Not done** — no raw delivery was captured. |
| 15 | **Passed.** With an invalid `PAYMENTS_KEY_MODE` deployed: checkout and manual reconcile `500 PAYMENTS_CONFIG_INVALID`, three `failed` runs recorded with `invalid_key_mode`, the statement still `200` with no pay option, the webhook `500` (so the provider redelivers). Restored: `ok`, `test`. For the first seconds after each deploy some requests still reach the previous version. |
| 16 | **Passed.** The `due_date` reminder carries *You can pay online from your statement:* and the staging web origin. |

Between 2026-12-03 and 2026-12-17 the hourly run completed without a failure other than the
three of step 15.

Whatever the walk shows that contradicts this page is fixed **here** (the document) or in its
own fix PR against the task that owns the code — and the walk is repeated.

---

## Production go-live checklist

The owner's act, on one label at a time. Nothing in the repository turns production on.

1. **The staging walk passed**, and the items it settles are settled — above all that
   deliveries verify (step 5) and that Pix was seen working, if Pix is to be offered.
2. **Decide the key-mode risk.** Nothing prevents a wrong key in an environment
   ([Key mode](#key-mode-is-a-declaration--nothing-checks-it)). Have a second person confirm
   which application each production secret came from.
3. **Cron Trigger allowance** confirmed for the account
   ([above](#cron-trigger-allowance--confirmed)).
4. **Provider panel, the real seller account:** the production application's access token;
   webhooks configured in **production mode** with the *Payments* topic and
   `https://<apiHost>/v1/webhooks/payments/mercadopago`; a **Pix key** on the account if `pix`
   is listed.
5. **Secrets** (each prompts for the value):

   ```bash
   bash scripts/create-secrets.sh PAYMENTS_MERCADOPAGO_SECRET_KEY     --env <label>
   bash scripts/create-secrets.sh PAYMENTS_MERCADOPAGO_WEBHOOK_SECRET --env <label>
   ```

6. **Configuration**, through a reviewed PR: in `env.<label>.vars` set
   `PAYMENTS_PROVIDERS` (e.g. `mercadopago:pix+card`) and `PAYMENTS_KEY_MODE` to **`live`**;
   `make cf-typegen`. Check `WEB_BASE_URL` is the real web origin.
7. `make infra-check-production LABEL=<label>` → both secrets `set`,
   `Declared, not verified: PAYMENTS_KEY_MODE = live`.
8. **Deploy:** take a D1 Time Travel bookmark first ([backup-restore.md](./backup-restore.md)),
   then `node scripts/cloudflare/deploy.mjs --label <label> -e production --scope all`.
9. **The R$ 1,00 charge.** Have an open receivable of R$ 1,00 on a student account that
   belongs to the staff (for example the charge of a R$ 1,00 event), then pay it as that
   student with a **real** card or Pix:
   - the statement turns *Paid online* by itself (the webhook verified);
   - the ledger shows one row: method *Online*, `mercadopago:<payment id>`, recorded by the
     system actor, R$ 1,00;
   - *Run reconcile now* → *Reconcile finished*, *Declared key mode: live*, nothing
     unreachable; *Payment exceptions* is empty;
   - the provider panel shows the same payment id and amount.
10. **Refund it** from the ledger row: `200`, a second row of −R$ 1,00 with
    `mercadopago:<refund id>`, recorded by the admin; the receivable shows its balance owed
    again (void it); the provider panel shows the refund. If the refund answers anything else, stop and read
    [Refunds](#refunds) — do not refund in the panel *and* in the console.
11. **Watch the first day:** `GET /v1/admin/ops/job-runs?job=reconcile_payments` shows 24 `ok`
    rows; the exceptions badge stays off.

**Rollback.** Retire (`mercadopago:`) rather than unbind while any payment can still be
refunded or disputed; `none` only if the provider itself is the problem — see
[Disable, retire and roll back](#disable-retire-and-roll-back). Neither touches the ledger:
money already recorded stays recorded.

---

## Never automate

Setting or rotating a provider secret, changing a provider list, deploying it, refunding and
clearing a dispute hold are deliberately not wrapped in a Make target, a script or a workflow.
A human types them, with the checks above done first. The assistant may print the exact command
with the placeholders filled in; it never runs it. No secret value, access token, signed URL or
payer detail belongs in a document, a commit, a PR description or a recorded walk.
