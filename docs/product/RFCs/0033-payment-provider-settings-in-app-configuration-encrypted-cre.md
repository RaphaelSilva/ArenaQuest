# RFC 0033: Payment provider settings: in-app configuration, encrypted credentials and WhatsApp fallback

**Date:** 2026-12-22
**Status:** Draft
**Author:** raphaelsilva
**Affected:**
- `packages/shared/ports/i-secret-cipher.ts` (new — `ISecretCipher`, the reusable encrypt/decrypt contract)
- `apps/api/src/adapters/crypto/aes-gcm-secret-cipher.ts` (new — AES-256-GCM over Web Crypto, HKDF-derived subkeys)
- `apps/api/src/core/crypto/master-key.ts` (new — reads and validates `MASTER_ENCRYPTION_KEY` / `MASTER_ENCRYPTION_KEY_PREVIOUS`)
- `apps/api/migrations/0037_create_payment_provider_settings.sql` (new — `payment_provider_settings`, `payment_provider_credentials`, `payment_provider_events`, `payment_contact_settings`)
- `packages/shared/ports/i-payment-provider-settings-repository.ts` (new), `apps/api/src/adapters/db/d1-payment-provider-settings-repository.ts` (new)
- `packages/shared/ports/i-payment-gateway.ts` (a provider *descriptor*: its credential names and a `verifyCredentials` call)
- `apps/api/src/core/payments/config.ts`, `gateway-registry.ts` (the provider list and the two secrets stop coming from `env`; `PAYMENTS_PROVIDERS` becomes a ceiling)
- `apps/api/src/core/payments/provider-settings-service.ts` (new — read, save, verify, enable/pause)
- `apps/api/src/container.ts` (payments wiring becomes lazy and asynchronous)
- `apps/api/src/adapters/payment/mercadopago-gateway-adapter.ts` (descriptor + credential verification)
- `apps/api/src/routes/admin/billing*.ts`, `apps/api/src/controllers/` (new admin routes under `/v1/admin/billing/payment-providers`)
- `apps/api/src/routes/payments-info.router.ts` (new — the anonymous `GET /v1/payments/info`), `apps/api/src/routes/index.ts`
- `apps/api/src/jobs/reconcile-payments.ts` (reads the stored settings; reports the declared key mode from them)
- `apps/api/wrangler.jsonc` (`PAYMENTS_PROVIDERS` re-read as a ceiling; `PAYMENTS_KEY_MODE` and the per-provider secrets retired)
- `scripts/cloudflare/provision-label.mjs`, `scripts/create-secrets.sh` (generate `MASTER_ENCRYPTION_KEY` per label and environment; stop reporting the provider secrets)
- `apps/web/src/app/(protected)/admin/billing/page.tsx`, `payment-methods-tab.tsx` (new — the *Meios de pagamento* tab)
- `apps/web/src/lib/admin-billing-api.ts` (the new calls), `apps/web/src/lib/api-types.gen.ts` (regenerated)
- `apps/web/src/components/billing/pay-action.tsx`, `apps/web/src/components/dashboard/PaymentDueCard.tsx` (WhatsApp fallback)
- `apps/api/src/core/auth/` and the credential route (password re-confirmation on credential replacement)
- `apps/web/src/lib/brand.ts`, `apps/web/src/app/page.tsx` (the WhatsApp number is read from a setting; the build var becomes the fallback)
- `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts` (new keys, identical in both)
- `CLAUDE.md`, `docs/operations/payments.md`, `docs/operations/payments-mercadopago.md`, `docs/operations/backup-restore.md`, `docs/onboarding.md` (the secret contract and the runbooks)

---

## Summary

Payment collection is configured today through Worker variables and secrets: enabling Mercado Pago,
choosing its methods or rotating a key means editing `wrangler.jsonc`, running a shell script and
deploying. This RFC moves that configuration into the product. An admin gets a *Meios de pagamento*
tab in the billing backoffice where a provider is switched on, paused and given its credentials; the
credentials are stored in D1 encrypted by the application (AES-256-GCM, Web Crypto) under a master
key that never leaves the Worker's secrets; and the encryption is a reusable port, so later features
can protect a value the same way. When online payment is not available, the student's *Pay* action
becomes a WhatsApp link instead of disappearing. The most important consequence: RFC 0026's rule
that provider secrets are "read for presence only, never written by the application" is replaced by
"written once through the admin screen, stored encrypted, never returned".

## Motivation

| Case | Today | With this RFC |
|---|---|---|
| A school owner wants to start accepting Pix | An operator edits `wrangler.jsonc`, sets two secrets from a shell, runs `infra-check`, deploys | The admin pastes two values in the backoffice and flips a switch |
| The provider key is rotated | Shell + redeploy; a typo is found at the first failed checkout | Replace in the screen; the new value is tested against the provider before the old one is dropped |
| Payments must stop for a few days | Edit the list to `mercadopago:` (retired) and redeploy | Pause switch; checkouts already open keep settling |
| A second provider is added later | New secret names, new vars, new runbook | A new adapter declares its credential names; the table and the screen already handle it |
| A student opens an invoice while payments are off | The *Pay* action renders nothing | *Pagar pelo WhatsApp*, with the invoice named in the message |
| Another feature needs to store a secret value | No shared mechanism | `ISecretCipher` with its own purpose key |

The owner's concern is operational friction: a setting that needs a deploy is a setting a customer
cannot own. The counterpart is safety — once a credential lives in the database it is in every dump
and every scheduled backup (RFC 0025 §4), so it must not be readable there.

## Goals & Non-Goals

**Goals**
- One backoffice page, usable on desktop and on a phone, to enable, pause and configure a payment
  provider, with Mercado Pago as the first.
- Provider credentials stored encrypted in D1, written through the API, never returned by it.
- A provider-agnostic schema: adding a provider adds an adapter, not a migration or a screen.
- A reusable `ISecretCipher` port with one AES-256-GCM adapter, portable across runtimes.
- A defined behaviour for the student's *Pay* action in every state, with WhatsApp as the fallback.
- A deployment-level kill switch that an operator can still pull without the backoffice.

**Non-Goals**
- **Buying a plan from the public landing page.** The landing plans are static placeholders with no
  link to billing plans, and the gateway only collects an existing receivable of a logged-in student
  (RFC 0026). Sign-up, contract and first invoice from an anonymous visit is a separate, later RFC;
  the landing page keeps its WhatsApp cards.
- **"Connect with Mercado Pago" (OAuth).** Explored as a design and deferred — see *Alternatives* §3.
- **A second payment provider.** The schema allows it; none is added.
- **Encrypting any other existing data.** The cipher is built to be reused; no current column is
  migrated to it here.
- **A managed key service (KMS).** The port allows a later adapter; none is written.
- **A general settings area for the tenant.** Only the payments WhatsApp number moves into the
  backoffice, on the payments tab.
- **Changing what the gateway does with money.** Checkout, webhook, refund and reconcile behaviour
  (RFC 0026) is untouched; only where their configuration comes from changes.

## Current State (for reference)

- **The provider list is a Worker var.** `PAYMENTS_PROVIDERS` is `none` or `provider:method+method`
  entries, parsed per request by `parsePaymentsConfig` (`apps/api/src/core/payments/config.ts:146`).
  Every `env.*` block of `apps/api/wrangler.jsonc` carries it; only budo staging is not `none`
  (`wrangler.jsonc:167`).
- **The two secrets are Worker secrets**, named per provider (`paymentSecretKeyVar`,
  `paymentWebhookSecretVar`, `config.ts:118-124`) and read by `readPaymentSecrets` (`config.ts:133`).
  A bound provider missing either one makes the configuration invalid — `500
  PAYMENTS_CONFIG_INVALID`, never a silent `none`.
- **`PAYMENTS_KEY_MODE` is a declaration** (`test` | `live`), reported by the reconcile run and by
  `infra-check`; no code infers a mode from a key.
- **The wiring is synchronous.** `buildPaymentsWiring(env, …)` (`gateway-registry.ts:144`) builds the
  `GatewayRegistry` from `env` alone inside `buildApp`; `container.ts:451,466` hands
  `payments.gateways.payOptions` to the statement as a plain function.
- **Retired is already a state.** `mercadopago:` (no methods) keeps the provider bound — webhooks
  verify, the hourly reconcile settles open checkouts — while offering nothing.
- **Provisioning never writes provider secrets.** `provision-label.mjs` generates only `JWT_SECRET`
  (per label and environment, over stdin, never overwritten) and reports the others by name.
- **The *Pay* action renders nothing without a method** (`apps/web/src/components/billing/pay-action.tsx`,
  "Empty → renders nothing"). An attempt in progress (`pendingCheckout`) is shown from the statement.
- **WhatsApp is a build-time brand value.** `NEXT_PUBLIC_BRAND_WHATSAPP` → `brand.whatsapp`
  (`apps/web/src/lib/brand.ts`), turned into a `wa.me` link with a pre-filled message by
  `whatsappLink` (`apps/web/src/lib/whatsapp.ts`). The landing page uses it for three contact cards.
- **Billing administration is `admin` only**, and its backoffice already has a tabbed page
  (`apps/web/src/app/(protected)/admin/billing/`: students, plans, extras, ledger, reports, exceptions).

## Proposed Design

### 1. `ISecretCipher` — the reusable encryption port

```ts
// packages/shared/ports/i-secret-cipher.ts
export interface SecretContext {
  /** What the value is for. One derived key per purpose, e.g. 'payment-credentials'. */
  purpose: string;
  /** Where the value lives. Authenticated, not secret, e.g. 'mercadopago:access_token'. */
  binding: string;
}

export interface ISecretCipher {
  encrypt(plaintext: string, context: SecretContext): Promise<string>;
  /** Throws `SecretDecryptError` on a wrong key, a wrong context or a tampered envelope. */
  decrypt(envelope: string, context: SecretContext): Promise<string>;
}
```

The adapter (`apps/api/src/adapters/crypto/aes-gcm-secret-cipher.ts`) uses `crypto.subtle` only — no
new dependency, and the same code runs on Workers, Node, Deno and Bun:

- **Master key.** `MASTER_ENCRYPTION_KEY` is 32 random bytes, base64. It is never used to encrypt.
- **Key per purpose.** `HKDF-SHA-256(master, salt = empty, info = 'arenaquest:v1:' + purpose)` gives
  a 256-bit AES-GCM key. A second feature using the cipher gets a different key from the same master,
  so the two cannot decrypt each other's values and neither wears out the other's nonce budget.
- **Encrypt.** A fresh random 96-bit IV per call; `binding` is the GCM additional authenticated data,
  so an envelope copied to another row or field fails to decrypt.
- **Envelope.** One string, safe for a `TEXT` column:
  `v1.<keyId>.<base64url(iv)>.<base64url(ciphertext || tag)>`. `v1` names the scheme (algorithm,
  derivation, layout). `keyId` is the first 8 hex characters of `SHA-256(master key)` — it identifies
  which master key wrote the envelope without revealing anything usable about it.
- **Rotation.** The cipher is built with the current key and, optionally,
  `MASTER_ENCRYPTION_KEY_PREVIOUS`. It always encrypts with the current one and decrypts with
  whichever `keyId` the envelope names. An envelope whose `keyId` matches neither is a
  `SecretDecryptError`.
- **Errors carry no material.** A failure exposes a class name only — never the envelope, the
  context's value, or a byte of plaintext.

Random 96-bit IVs are safe up to about 2^32 encryptions per derived key; a credential table writes a
handful of values per year.

### 2. The master key

- A Worker **secret**, generated by `provision-label.mjs` **per label and per environment**, handed
  to wrangler over stdin and never overwritten once set — exactly the `JWT_SECRET` contract. A shared
  key would let one tenant's database dump be decrypted with another tenant's Worker.
- **Missing or malformed** (`core/crypto/master-key.ts`: not base64, not 32 bytes): the routes that
  need a credential answer `500 PAYMENTS_CONFIG_INVALID` and the reconcile run records a failed row.
  Never a silent "payments off".
- **Custody.** The key is part of what a restore needs: a D1 dump restored without it holds
  unreadable credentials. The operator keeps a copy outside Cloudflare, and
  `docs/operations/backup-restore.md` says so. Losing the key loses no money and no ledger row — the
  admin pastes the credentials again.
- **Local and preview.** `make setup` writes a generated key to `.dev.vars`. A candidate preview
  receives no secret from the staging Worker, so it has no master key; §5 keeps payments off there.

### 3. Schema (migration 0037)

```sql
CREATE TABLE payment_provider_settings (
  provider          TEXT PRIMARY KEY,                 -- 'mercadopago'
  enabled           INTEGER NOT NULL DEFAULT 0,       -- 0 = paused
  methods           TEXT    NOT NULL DEFAULT '[]',    -- JSON array: ["pix","card"]
  key_mode          TEXT    NOT NULL DEFAULT 'test' CHECK (key_mode IN ('test','live')),
  application_name  TEXT,                             -- free note, optional, not a secret
  verified_at       TEXT,                             -- last successful credential check
  rejected_at       TEXT,                             -- last time the provider refused the credentials
  updated_by        TEXT NOT NULL REFERENCES users(id),
  updated_at        TEXT NOT NULL
);

CREATE TABLE payment_provider_credentials (
  provider    TEXT NOT NULL REFERENCES payment_provider_settings(provider) ON DELETE CASCADE,
  name        TEXT NOT NULL,                          -- 'access_token', 'webhook_secret'
  envelope    TEXT NOT NULL,                          -- ISecretCipher output
  hint        TEXT NOT NULL,                          -- last 4 characters, for display
  updated_by  TEXT NOT NULL REFERENCES users(id),
  updated_at  TEXT NOT NULL,
  PRIMARY KEY (provider, name)
);

CREATE TABLE payment_provider_events (
  id          TEXT PRIMARY KEY,
  provider    TEXT NOT NULL,
  action      TEXT NOT NULL,   -- enabled | paused | methods_changed | credential_replaced |
                               -- key_mode_changed | application_name_changed | verification_failed
  detail      TEXT,            -- a credential or method *name*; never a value
  actor_id    TEXT NOT NULL REFERENCES users(id),
  created_at  TEXT NOT NULL
);
```

No column is named after a Mercado Pago concept. `application_name` is the owner's request: a plain
label that helps match the configuration to the application listed in the provider's panel. The
system neither uses nor checks it, and replacing a credential does not change it.

The cipher context for a credential is `{ purpose: 'payment-credentials', binding:
'<provider>:<name>' }`.

### 4. The provider descriptor

`IPaymentGateway` gains what the screen and the save path need, so neither hardcodes a provider:

```ts
export interface PaymentProviderDescriptor {
  provider: PaymentProviderName;
  /** Every credential the adapter needs to work, in display order. */
  credentials: ReadonlyArray<{ name: string; required: true }>;
  methods: ReadonlyArray<PaymentMethodName>;
}

/** Resolves when the provider accepts the credentials; throws a refusal or a retryable error. */
verifyCredentials(): Promise<{ accountLabel: string | null }>;
```

Mercado Pago declares `access_token` and `webhook_secret`. `verifyCredentials` makes one read-only
authenticated call with the access token; which endpoint is an implementation detail checked against
the provider's documentation. The webhook secret cannot be checked actively — it is proven by the
first correctly signed delivery, which the screen reports as "last signed notification received".

### 5. Where the configuration now comes from

| Input | Before | After |
|---|---|---|
| Which providers and methods are offered | `PAYMENTS_PROVIDERS` | `payment_provider_settings`, **bounded by** `PAYMENTS_PROVIDERS` |
| Provider secrets | Worker secrets | `payment_provider_credentials`, decrypted on use |
| Key mode | `PAYMENTS_KEY_MODE` | `payment_provider_settings.key_mode` |

`PAYMENTS_PROVIDERS` keeps its grammar and changes meaning: it is the **ceiling** of the deployment.
A provider or method that is not in it cannot be enabled from the screen, and `none` (or an absent
var) turns payments off whatever the database says — the operator's kill switch, and the reason a
candidate preview (whose `previews.vars` carries no list) stays off while reading staging's database.


A provider's state is computed, never stored:

| State | Condition | Offers methods | Settles open checkouts |
|---|---|---|---|
| `not_configured` | no settings row, or a required credential is missing | no | no |
| `paused` | credentials complete, `enabled = 0` | no | **yes** |
| `active` | credentials complete, `enabled = 1`, inside the ceiling | yes | yes |
| `blocked` | configured, but outside the ceiling | no | yes |

`paused` is RFC 0026's *retired* form reached from a switch: the provider stays bound, so a student
who already opened the hosted page can finish and the webhook and the hourly reconcile still settle
it.

**Wiring.** `buildPaymentsWiring` stops being synchronous. The container exposes a lazy
`payments()` that reads the settings rows once per request (one indexed query, memoised on the
request) and builds the registry. A credential is decrypted only by the code path that calls the
provider or verifies a webhook; a statement read needs the settings row but no decryption.
`payOptions` becomes an awaited call in `accounting-service.ts`.

**Runtime refusal.** When a provider call fails with an authentication refusal, the adapter's caller
stamps `rejected_at`; the screen shows the provider as *with a problem* until a successful
verification clears it. The provider is not paused automatically — a transient refusal must not
switch a school's payments off.

### 6. Admin API

All under `/v1/admin/billing/payment-providers`, `requireRole(ADMIN)`, `Cache-Control: no-store`.

| Route | Purpose |
|---|---|
| `GET /` | Every provider the deployment knows: state, methods, ceiling, key mode, application name, per credential `{ name, set, hint, updatedAt, updatedBy }`, `verifiedAt`, `rejectedAt`, the webhook URL to paste in the provider's panel, the last 10 events |
| `PATCH /{provider}` | `enabled`, `methods`, `keyMode`, `applicationName` (strict body) |
| `PUT /{provider}/credentials/{name}` | `{ value, currentPassword }` — confirm the password, verify, then store |
| `POST /{provider}/verify` | Run `verifyCredentials` with the stored values |

Rules:

- **No route returns a credential**, in whole or in part beyond the 4-character `hint`. There is no
  "reveal" action for any role.
- **Verify before store.** `PUT …/credentials/access_token` builds the adapter with the candidate
  value and calls `verifyCredentials`; a refusal is `422 PAYMENTS_CREDENTIAL_REJECTED` and the stored
  value is untouched. A retryable provider error is `503 PAYMENTS_PROVIDER_BUSY`, nothing written.
- **Enabling needs a complete provider:** `409 PAYMENTS_PROVIDER_INCOMPLETE` when a required
  credential is missing, `409 PAYMENTS_PROVIDER_BLOCKED` when the ceiling excludes it.
- **Unknown provider or credential name:** `404`.
- **Password again, for credentials only.** `PUT …/credentials/{name}` carries `currentPassword`;
  a wrong one is `403 PASSWORD_CONFIRMATION_FAILED`, counted by the login rate limiter's rules, and
  nothing is verified or stored. Switching on, pausing and changing methods need the session only.
- **Rate limit:** credential writes are limited per admin (`rl:payment-settings:`, 10/h).
- **Every change writes a `payment_provider_events` row** with names only.
- **Logging:** the request body of the credential route is never logged, by the route or by any
  error path; the secret contract of RFC 0026 for provider responses is unchanged.

### 7. The backoffice tab

A seventh tab, *Meios de pagamento*, on the billing page (design: the canvas in *References*).

- **Provider card:** name, state chip (*Recebendo* / *Pausado* / *Com problema* / *Não configurado*),
  one master switch.
- **Formas aceitas:** one switch per method the descriptor and the ceiling allow.
- **Credenciais:** the optional *application name* note, then one row per credential the descriptor
  declares — masked value with its hint, who saved it and when, and *Substituir*, which opens an
  inline password field with *Testar e salvar*. The list is rendered from the API, not hardcoded.
- **Endereço de notificação:** read-only, with *Copiar*.
- **Estas credenciais são de:** *Teste* / *Produção* — the admin's declaration.
- **Conexão:** last verification, the account label the provider returned, *Testar*.
- **Side column:** a live preview of what a student sees in the current state, and the last changes.
- **Contato para pagamento:** the WhatsApp number of §9, with the note that it is shown to students
  when online payment is unavailable and on the landing page.
- **Paused notice:** no new payment can start; the ones already open still settle; credentials are kept.

On a phone the tab strip scrolls sideways, the side column — preview included — drops to the end of
the page, below the card, and each action button wraps under its field. Every string goes through the dictionaries.

### 8. The student's *Pay* action

| State | What the student sees on a payable receivable |
|---|---|
| A method is offered | One button per method (today), plus a secondary *Falar no WhatsApp* link |
| Nothing offered, attempt in progress | *Continuar pagamento* (today) |
| Nothing offered, tenant has a WhatsApp number | *Pagar pelo WhatsApp* as the primary action |
| Nothing offered, no WhatsApp number | Nothing (today) |

The WhatsApp link reuses `whatsappLink` with a pre-filled message naming the receivable and its
amount. The decision is made in the web app from `payOptions`, `pendingCheckout` and
`brand.whatsapp`; the API contract of the statement does not change. The student is never told why
online payment is unavailable. `PaymentDueCard` follows the same table.

### 9. The payments contact and the public payment information route

The owner decided that the WhatsApp number used for payment matters is edited in the backoffice, on
the *Meios de pagamento* tab, and that a public route may expose what a page needs to draw a payment
button.

**Storage.** One row, not tied to a provider:

```sql
CREATE TABLE payment_contact_settings (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  whatsapp    TEXT,                                  -- wa.me digits, or NULL
  updated_by  TEXT NOT NULL REFERENCES users(id),
  updated_at  TEXT NOT NULL
);
```

- The number is **not a secret**: plain text, normalised on write with the shared
  `normalizeWhatsapp` (`packages/shared/domain/contact/whatsapp.ts`), so the API refuses exactly the
  numbers the web would refuse to render (`400`).
- `PUT /v1/admin/billing/payment-contact` (`admin`, `{ whatsapp: string | null }`) writes it and
  records an event; `GET /v1/admin/billing/payment-providers` returns it with the providers.
- There is **one number**. It serves *Pagar pelo WhatsApp* in the student area and the landing
  page's WhatsApp cards.
- `NEXT_PUBLIC_BRAND_WHATSAPP` stays as the **fallback** while no number was saved, so no tenant
  loses its landing-page cards on the day this ships.

**`GET /v1/payments/info` — the third anonymous route.** Mounted beside `/events` and the payment
webhook, not under `routes/public/` (that directory means "non-admin, authenticated"):

```json
{ "contact": { "whatsapp": "5519999991155" },
  "online": { "available": true, "methods": ["pix", "card"] } }
```

- It answers **only** what a page needs to draw a payment button: the public number (or `null`) and
  whether online payment is currently offered, with its method names. Never a provider name, a
  state reason (`paused`, `blocked`, a refused credential), the key mode, the application name or
  anything about credentials. An invalid payments configuration answers `available: false`, not an
  error — the route must not be an oracle for the deployment's health.
- IP-keyed `KvRateLimiter` (60 rpm, the events board's limit), `Cache-Control: public, max-age=60`.
- No token is read; the answer is the same for every caller.
- The landing page (`apps/web/src/app/page.tsx`, server-rendered) and the logged-in area both read
  it; `brand.whatsapp` becomes "the setting, else the build value".

### 10. Operations and documentation

- `provision-label.mjs` generates `MASTER_ENCRYPTION_KEY`; `ONLY=secrets` adds it to the existing
  labels. `infra-check` reports it by name and stops listing `PAYMENTS_<PROVIDER>_*`.
- `docs/operations/payments.md` is rewritten around the screen: the go-live is "paste, test, declare
  *Produção*, switch on"; rotating a provider key is *Substituir*; rotating the master key is "set
  `…_PREVIOUS`, set the new key, re-save each credential, remove `…_PREVIOUS`".
- `CLAUDE.md` replaces the RFC 0026 secret contract paragraph and the *Payments* command notes.
- **Migrating budo staging:** after the deploy, the admin pastes the two sandbox values in the
  screen; then the two old Worker secrets are deleted. No code reads both sources.

## Alternatives Considered

1. **Keep the secrets in the Worker and let the API write them through Cloudflare's API.** Rejected:
   the Worker would need an account-scoped API token able to rewrite its own secrets — a far larger
   credential than the one being protected — and the mechanism would not be portable.
2. **Store the credentials in D1 unencrypted.** Rejected: every scheduled backup, every manual dump
   and every local restore of production would carry a live provider key.
3. **"Connect with Mercado Pago" (OAuth) — deferred, not rejected.** The admin authorises ArenaQuest
   in the provider's site and pastes nothing. It needs an ArenaQuest application registered with the
   provider, a callback flow and token refresh, and whether the webhook signature then becomes a
   single platform secret was not verified against the provider's documentation. The encrypted
   credential table of this RFC is what such a flow would store its tokens in.
4. **A guided three-step dialog (paste → test → switch on).** Designed and set aside by the owner in
   favour of the single tab; "verify before store" keeps the step that mattered.
5. **Encrypt directly with the master key, no derivation.** Rejected: every future use of the cipher
   would share one key and one nonce budget, and a value from one feature could be decrypted by
   another feature's code path.
6. **A disabled *Pay* button with an explanation when payments are paused.** Replaced by the
   WhatsApp fallback: a dead button states a problem, a WhatsApp link offers a way to pay.
7. **A general `encrypted_secrets` key-value table.** Rejected for now: payment credentials need
   their own metadata (provider, hint, who and when) and their own access rule; what is shared is the
   cipher, not the table.

## Implementation Plan

About 9 dev days in six phases; each leaves the product working.

### Phase 0 — Cipher and master key (~1 day)
`ISecretCipher`, the AES-GCM adapter, `master-key.ts`, the provisioner and `make setup` generating
the key, unit tests (round trip, wrong binding, wrong purpose, tampered envelope, previous-key
decrypt, malformed key).

### Phase 1 — Schema and settings service (~2 days)
Migration 0037, the repository, the provider descriptor, `provider-settings-service.ts`, the lazy
asynchronous wiring, the ceiling semantics of `PAYMENTS_PROVIDERS`, the computed state. After this
phase the gateway reads its configuration from D1; nothing can be edited yet except by tests.

### Phase 2 — Admin API (~1.5 days)
The four routes, verify-before-store, events, rate limit, OpenAPI components.

### Phase 3 — Backoffice tab (~2 days)
The tab, desktop and phone, dictionaries, tests.

### Phase 4 — WhatsApp setting and fallback (~1.5 days)
The contact setting and `GET /v1/payments/info` (§9), the landing page reading it, then `pay-action.tsx` and `PaymentDueCard.tsx`.

### Phase 5 — Operations (~1 day)
`infra-check`, runbooks, `CLAUDE.md`, the budo staging migration, removal of the retired vars and
secrets from `wrangler.jsonc` and from the Workers.

## Tradeoffs & Risks

| Risk | Mitigation |
|---|---|
| The master key is lost | Credentials become unreadable, not money: the admin pastes them again. Custody outside Cloudflare is a documented operator duty |
| Someone who can deploy the Worker or read its secrets can decrypt | Same exposure as today's Worker secrets; the design improves the database-dump case and worsens none |
| An admin account is taken over | Replacing a credential needs the password again; it cannot read the current one; every change is in `payment_provider_events` |
| A wrong credential is saved | Verify-before-store for the access token; the webhook secret is confirmed by the first signed delivery and a bad signature already surfaces in *Payment exceptions* |
| Payments wiring now costs a D1 read | One indexed query per request that touches payments, memoised; no decryption on statement reads |
| Two sources of truth during the migration | None: the env secrets stop being read in Phase 1; budo staging (sandbox only) is re-entered by hand |
| The ceiling still needs a deploy to open a new label | One-time operator step per label, accepted by the owner for the kill switch it buys |
| A third anonymous route | It returns a number the tenant already publishes and one boolean with method names; rate-limited, cacheable, no token read, no state reason |
| A restore of production into the local replica | Carries envelopes the local master key cannot open — intended: production credentials never reach a workstation |
| The declared key mode is wrong | Unchanged from RFC 0026: it is a declaration; the reconcile run and the screen report it |

## Success Criteria

- An admin enables Mercado Pago on a label with `PAYMENTS_PROVIDERS` allowing it, using only the
  backoffice, and a sandbox Pix payment settles on the ledger. *(Phases 1–3)*
- `SELECT * FROM payment_provider_credentials` and a `backup-d1` dump contain no substring of either
  credential. *(Phase 1)*
- No API response, log line, error message or `payment_provider_events` row contains a credential
  beyond its 4-character hint. *(Phase 2)*
- Saving a refused access token answers `422` and the previous value still creates checkouts. *(Phase 2)*
- Pausing while a checkout is open: the statement offers no method, the open checkout settles when
  paid. *(Phase 1)*
- With `PAYMENTS_PROVIDERS = none`, an `active` row in the database offers nothing. *(Phase 1)*
- An envelope moved to another `(provider, name)` row fails to decrypt. *(Phase 0)*
- With `MASTER_ENCRYPTION_KEY_PREVIOUS` set, envelopes written under the old key still decrypt and
  new writes use the new one. *(Phase 0)*
- A payable invoice with nothing offered and a tenant WhatsApp number shows *Pagar pelo WhatsApp*
  with the receivable in the message; without a number it shows nothing. *(Phase 4)*
- `GET /v1/payments/info` answers without a token, and its body is identical for a paused provider,
  an unconfigured one and an invalid configuration (`available: false`). *(Phase 4)*
- Changing the number in the backoffice changes the landing page and the student area with no
  deploy. *(Phase 4)*
- The tab is usable at 390 px wide without horizontal page scroll. *(Phase 3)*
- `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage` passes. *(Phases 3–4)*

## Open Questions

### Open Decisions

None.

### Resolved Decisions

- **The configuration surface is a tab in the billing backoffice** (proposal A); the guided dialog
  and the OAuth connection were set aside. — product owner, 2026-12-22.
- **Application-level encryption with AES-256-GCM over Web Crypto**, under a master key named
  `MASTER_ENCRYPTION_KEY`, in a decoupled implementation reusable by other parts of the software. —
  product owner, 2026-12-22.
- **The credential table is provider-agnostic**, so a future payment provider needs no new table. —
  product owner, 2026-12-22.
- **An optional application-name note** sits in the provider's general settings, in plain text, not
  tied to the credentials. — product owner, 2026-12-22.
- **WhatsApp is the fallback of the *Pay* action** when online payment is not available. — product
  owner, 2026-12-22.
- **Replacing a credential asks for the admin's password again; no other change on the tab does.** —
  product owner, 2026-12-22.
- **The tenant's WhatsApp number becomes a backoffice setting** instead of a build-time value. —
  product owner, 2026-12-22.
- **With online payment available, the student still sees a secondary *Falar no WhatsApp* link.** —
  product owner, 2026-12-22.
- **`PAYMENTS_PROVIDERS` becomes a ceiling and a kill switch** — the database decides inside what
  the var allows, and `none` turns payments off. — product owner, 2026-12-22.
- **One WhatsApp number, for payment matters, edited on the payments tab.** — product owner,
  2026-12-22. *Conductor's reading:* the same number feeds the landing page's WhatsApp cards, with
  the build-time value as fallback.
- **A public route may expose payment information** needed to draw a payment button, the WhatsApp
  number included. — product owner, 2026-12-22. *Technical, conductor:* it is
  `GET /v1/payments/info`, limited to the number, availability and method names.
- **On a phone, the "what the student sees" preview sits at the end of the page.** — product owner,
  2026-12-22.
- **The page must work on a phone.** — product owner, 2026-12-22.
- **Paying for a plan from the landing page is out of this RFC.** — proposed by the conductor,
  2026-12-22; the owner asked for the recommendation and did not object.
- *Technical, conductor:* per-purpose keys are derived with HKDF; the envelope is a single versioned
  string carrying a key id; pause maps to RFC 0026's retired state; provider state is computed, not
  stored.

## References

- Design canvas (desktop, phone, *Pay* action states): https://claude.ai/artifact/UjBEmCAVtzh69vjG3s9rR6
- Relevant code: `apps/api/src/core/payments/config.ts:118-146`, `apps/api/src/core/payments/gateway-registry.ts:51-152`,
  `apps/api/src/container.ts:451-466`, `apps/api/wrangler.jsonc:61,167`,
  `apps/web/src/components/billing/pay-action.tsx`, `apps/web/src/lib/whatsapp.ts`, `apps/web/src/lib/brand.ts`,
  `scripts/cloudflare/provision-label.mjs`
- Related RFCs: RFC 0026 (payment gateway — the collector this RFC configures, and the secret
  contract it replaces), RFC 0025 (backups — why a database dump must not carry a readable key),
  RFC 0012 (label provisioning and its secret contract), RFC 0021 (candidate previews)
