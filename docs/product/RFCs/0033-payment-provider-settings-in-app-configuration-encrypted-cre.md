# RFC 0033: Payment provider settings: in-app configuration, encrypted credentials and WhatsApp fallback

**Date:** 2026-12-22
**Status:** Draft
**Author:** raphaelsilva
**Supersedes:** RFC 0026 decisions R6 ("no configuration screen") and R13 (provider secrets and key mode in the deployment config), and RFC 0026 §7's rule that the *Pay* action and the dashboard card render nothing when no method is offered
**Affected:**
- `packages/shared/ports/i-secret-cipher.ts` (new — `ISecretCipher`, the reusable encrypt/decrypt contract)
- `apps/api/src/adapters/crypto/aes-gcm-secret-cipher.ts` (new — AES-256-GCM over Web Crypto, HKDF-derived subkeys)
- `apps/api/src/core/crypto/master-key.ts` (new — reads and validates `MASTER_ENCRYPTION_KEY` / `MASTER_ENCRYPTION_KEY_PREVIOUS`)
- `apps/api/migrations/0037_create_payment_provider_settings.sql` (new — `payment_provider_settings`, `payment_provider_credentials`, `payment_settings_events`, `payment_contact_settings`)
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
- `apps/web/src/lib/brand.ts`, `apps/web/src/app/page.tsx` (the WhatsApp number is read from a setting; the build var becomes the fallback)
- `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts` (new keys, identical in both)
- `config/deployment.schema.jsonc` (the payment vars, the per-provider secrets and their `requiredWhen` go; `MASTER_ENCRYPTION_KEY` is declared)
- `scripts/label.mjs` (stops writing `PAYMENTS_KEY_MODE` when it regenerates `wrangler.jsonc`)
- `scripts/setup-local.sh`, `apps/api/.dev.vars.example`, `apps/api/worker-configuration.d.ts` (the local master key; regenerated bindings)
- `apps/api/src/core/billing/accounting-service.ts`, `billing-service.ts` (`payOptions` and `statementPayLink` become awaited)
- `apps/api/src/core/payments/gateway-service.ts`, `apps/api/src/controllers/payments-webhook.controller.ts`, `apps/api/src/routes/webhooks/payments.router.ts`, `apps/api/src/index.ts` (the asynchronous wiring; reopening an open checkout of a paused provider)
- `apps/web/src/app/(protected)/billing/page.tsx` (the note shown when nothing is offered)
- `apps/web/src/app/(protected)/admin/billing/payment-link.tsx` (shows the open checkout of a paused provider)
- `apps/api/src/openapi/components/payments.ts`, `apps/api/openapi.json` (the new routes and the statement's `payContact`)
- `apps/api/src/controllers/profile.controller.ts` (its current-password check is extracted and shared with the credential routes)
- `docs/product/RFCs/0026-*.md` (a pointer to this RFC beside R6 and R13)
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

- **Master key.** `MASTER_ENCRYPTION_KEY` is 32 random bytes, standard base64 (44 characters). It
  is never used to encrypt. The provisioner's existing generator returns hex and is **not** reused —
  64 hex characters would decode as 48 bytes and be rejected.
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

- A Worker **secret**, generated by `provision-label.mjs` **per label and per environment**. A shared
  key would let one tenant's database dump be decrypted with another tenant's Worker.
- **Its contract differs from `JWT_SECRET` in one point: a human must hold a copy.** `JWT_SECRET` is
  piped to wrangler and seen by no one, which is right for a key that can be regenerated at the cost
  of a re-login. This key cannot be read back from Cloudflare and a restore needs it. So the
  provisioner **shows it once, on the terminal, at generation** and waits for the operator to
  confirm it was stored; it refuses to generate one without a TTY (CI never creates it), and it
  never writes it to disk, to argv or to a log. It is never overwritten once set.
- **Custody.** The operator keeps that copy outside Cloudflare (a password manager), and
  `docs/operations/backup-restore.md` lists it as part of a restore. Losing it loses no money and no
  ledger row — the admin pastes the credentials again.
- **Rotation** is the one case where a set key is replaced, and it has its own command so the
  ordinary provisioning rule ("a set secret is kept") stays intact:
  `make set-new-label LABEL=x ONLY=rotate-master-key` (one environment, TTY only). In this order:
  1. it asks the operator for the **current** key (hidden prompt, from their copy), checks it against
     the `keyId` the API reports, and sets it as `MASTER_ENCRYPTION_KEY_PREVIOUS`;
  2. it generates the new key, shows it once, waits for the confirmation, and sets it as
     `MASTER_ENCRYPTION_KEY`;
  3. the operator (as an admin) runs `POST …/payment-providers/reencrypt` (§6), which writes every
     stored envelope again under the current key — no plaintext leaves the Worker and no school has
     to fetch a value from the provider again;
  4. `ONLY=drop-previous-master-key` removes `…_PREVIOUS`, and refuses while the API still reports an
     envelope under the previous `keyId`.

  A secret change takes effect without a deploy, so *previous first* is what keeps every envelope
  readable at each step.
- **Missing, malformed or wrong.** `core/crypto/master-key.ts` checks, without decrypting anything,
  that the key is 32 bytes of base64 and that every stored envelope **of a provider the ceiling names**
  carries the `keyId` of the current or the previous key (a leftover row of a provider outside the
  ceiling is ignored). Any failure is an **invalid payments configuration**, with exactly today's
  consequences: the payment routes answer `500 PAYMENTS_CONFIG_INVALID`, statements answer
  `payOptions: []` (so the student gets the WhatsApp fallback, not a button that fails), the
  reconcile run records a failed row, and the admin tab says the stored credentials cannot be read.
  Never a silent "payments off".
- **What the cheap check cannot see.** A tampered or moved envelope with a valid `keyId` is found
  only when it is decrypted — by a checkout, a webhook or the reconcile run. That failure is the same
  invalid configuration at that point: `500 PAYMENTS_CONFIG_INVALID` for a checkout, a `500` to the
  provider (which redelivers), a failed reconcile row; and it sets `unreadable_at` on the provider's
  settings row, so the next statement offers nothing and the tab shows the problem.
- **Not required by the deploy preflight.** `MASTER_ENCRYPTION_KEY` is declared in
  `deployment.schema.jsonc` as optional and is exempt on Preview base configs, so a label on `none`
  deploys without it and the automatic staging deploy is unaffected. A label whose committed ceiling
  names a provider and has no key is a gap `infra-check` reports with its fix command, and at run
  time an invalid configuration.
- **Local and preview.** `make setup` writes a generated key to `.dev.vars`. A candidate preview
  receives no secret and no provider list, so §5 leaves payments fully off there and nothing is
  decrypted.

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
  account_ref       TEXT,                             -- the provider's stable account id at the last verification (not a secret)
  unreadable_at     TEXT,                             -- a stored envelope failed to decrypt at use
  account_label     TEXT,                             -- the account's display name, as the provider returned it at the last verification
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

CREATE TABLE payment_settings_events (
  id          TEXT PRIMARY KEY,
  provider    TEXT,            -- NULL for a change that belongs to no provider (the contact)
  action      TEXT NOT NULL,   -- enabled | paused | methods_changed | credential_replaced |
                               -- key_mode_changed | application_name_changed | verification_failed |
                               -- contact_changed | reencrypted
  detail      TEXT,            -- a credential or method *name*; never a value
  actor_id    TEXT NOT NULL REFERENCES users(id),
  created_at  TEXT NOT NULL
);
```

No column is named after a Mercado Pago concept. `application_name` is the owner's request: a plain
label that helps match the configuration to the application listed in the provider's panel. The
system neither uses nor checks it, and replacing a credential does not change it.

The `hint` is stored in plain text, so every backup carries the last four characters of each
credential — enough to recognise a key, not to use one.

The cipher context for a credential is `{ purpose: 'payment-credentials', binding:
'<provider>:<name>' }`.

### 4. The provider descriptor

Each provider publishes a descriptor with what the screen and the save path need, so neither
hardcodes a provider:

```ts
export interface PaymentProviderDescriptor {
  provider: PaymentProviderName;
  /** Every credential the adapter needs to work, in display order. */
  credentials: ReadonlyArray<{ name: string; required: true }>;
  methods: ReadonlyArray<PaymentMethodName>;
  /**
   * Takes candidate values, so one credential can be checked before the others exist. Resolves
   * when the provider accepts them; throws a refusal or a retryable error. `null` when the values
   * given cannot be checked actively.
   */
  verifyCredentials(
    values: Readonly<Record<string, string>>,
  ): Promise<{ accountRef: string; accountLabel: string | null } | null>;
}
```

The descriptor is registered beside each factory in `gateway-registry.ts`; `IPaymentGateway` itself
does not change.

Mercado Pago declares `access_token` and `webhook_secret`. `verifyCredentials` makes one read-only
authenticated call with the access token; which endpoint is an implementation detail checked against
the provider's documentation. The webhook secret cannot be checked actively, so it is stored unverified and proven by
the first correctly signed delivery. The screen computes that from data that already exists: the
latest `gateway_events.received_at` for the provider, compared with the secret's `updated_at`. While
no signed delivery arrived after the secret was saved, the card says so. Credentials are saved one
at a time, in any order; the provider is `not_configured` until all are present.

### 5. Where the configuration now comes from

| Input | Before | After |
|---|---|---|
| Which providers and methods are offered | `PAYMENTS_PROVIDERS` | `payment_provider_settings`, **bounded by** `PAYMENTS_PROVIDERS` |
| Provider secrets | Worker secrets | `payment_provider_credentials`, decrypted on use |
| Key mode | `PAYMENTS_KEY_MODE` | `payment_provider_settings.key_mode` |

`PAYMENTS_PROVIDERS` keeps its grammar and changes meaning: it is the **ceiling** of the deployment.

- **`none`, or an absent var, is the hard stop, exactly as today:** no provider is bound, the webhook
  and checkout routes answer `404`, the reconcile run records nothing, and no settings row is read
  for a decision nor any envelope decrypted. This is the operator's kill switch for "the provider
  itself is the problem", and the reason a candidate preview (whose `previews.vars` carries no list)
  stays off while reading staging's database.
- **A provider named in the list is bound** when its credentials are complete. The methods the list
  gives it are the most the screen can switch on; `mercadopago:` (no methods) binds it and lets the
  screen offer nothing — today's *retired* form.
- **A provider not named in the list is unbound**, whatever the database holds.

A provider's state is computed, never stored:

| State | Condition | Bound | Offers methods | Settles open checkouts |
|---|---|---|---|---|
| `off` | the ceiling is `none` or does not name the provider | no | no | no |
| `not_configured` | named, but a required credential is missing | no | no | no — see below |
| `paused` | named, credentials complete, `enabled = 0` | yes | no | **yes** |
| `active` | named, credentials complete, `enabled = 1` | yes | the enabled methods the ceiling allows | yes |

**`not_configured` is quiet, and that is a change.** Today a provider named in the list without its
secrets is an invalid configuration, because an operator who named it meant to bind it. Under a
ceiling, "named and not yet configured" is the normal resting state of every label that is *allowed*
a provider, so it offers nothing and fails nothing. The loud case is kept where it matters: a
provider that is `not_configured` or `off` **while it has open checkouts** fails the reconcile run,
as RFC 0026 already does for an unbound provider.

On top of these, an unusable master key or an envelope it cannot open makes the whole payments
configuration **invalid** (§2), which overrides every state.

`paused` is RFC 0026's *retired* form reached from a switch: the provider stays bound, so a student
who already opened the hosted page can finish and the webhook and the hourly reconcile still settle
it. Removing a provider from the ceiling while it has open checkouts keeps RFC 0026's rule — the
reconcile run fails until they are settled or expired — so the runbook order stays "pause, wait,
then unbind".

**Wiring.** `buildPaymentsWiring` stops being synchronous. The container exposes a lazy
`payments()` that reads the settings rows once per request (one indexed query, memoised on the
request) and builds the registry. A credential is decrypted only by the code path that calls the
provider or verifies a webhook; a statement read needs the settings row but no decryption.
`payOptions` becomes an awaited call in `accounting-service.ts`, and so does `statementPayLink` in
`billing-service.ts` (the reminder e-mails' pay line).

**No automatic "refused" flag from runtime calls.** A provider answers `401`/`403` for reasons that
are not bad credentials (the runbooks record both for valid sandbox credentials), so no checkout,
refund or reconcile call marks a provider as refused. `rejected_at` is written only by an explicit
verification — on save, or the *Testar* button — and cleared by a successful one.

### 6. Admin API

All under `/v1/admin/billing/payment-providers`, `requireRole(ADMIN)`, `Cache-Control: no-store`.

| Route | Purpose |
|---|---|
| `GET /` | Every provider the deployment knows: state, methods, ceiling, key mode, application name, account label, last signed notification, per credential `{ name, set, hint, updatedAt, updatedBy }`, `verifiedAt`, `rejectedAt`, the webhook URL to paste in the provider's panel, the last 10 events |
| `PATCH /{provider}` | `enabled`, `methods`, `keyMode`, `applicationName` (strict body) |
| `PUT /{provider}/credentials/{name}` | `{ value, currentPassword }` — confirm the password, verify, then store |
| `POST /{provider}/verify` | Run `verifyCredentials` with the stored values |
| `POST /reencrypt` | Write every stored envelope again under the current master key (§2); answers counts only |
| `DELETE /{provider}/credentials/{name}` | Remove a stored credential; `currentPassword` required |
| `PUT /v1/admin/billing/payment-contact` | The payments contact of §9 |

Rules:

- **No route returns a credential**, in whole or in part beyond the 4-character `hint`. There is no
  "reveal" action for any role.
- **Verify before store, where a check exists.** `PUT …/credentials/access_token` calls the
  descriptor's `verifyCredentials` with the candidate value; a refusal is `422 PAYMENTS_CREDENTIAL_REJECTED` and the stored
  value is untouched. A credential with no active check (the webhook secret) is stored as given. A retryable provider error is `503 PAYMENTS_PROVIDER_BUSY`, nothing written.
- **A different provider account is a guarded change.** Verification returns the provider's stable
  account id, stored as `account_ref`. Replacing the access token with one of **another account**
  is refused with `409 PAYMENTS_OPEN_CHECKOUTS` while that provider has an open checkout (pause,
  wait for them to settle or expire, then replace), and otherwise needs `confirmAccountChange: true`
  (`409 PAYMENTS_ACCOUNT_CHANGED` without it). The screen states the consequence before asking:
  payments received in the previous account can no longer be refunded from ArenaQuest.
- **Removing a credential** is refused with `409` while the provider is enabled or has an open
  checkout.
- **Enabling needs a complete provider:** `409 PAYMENTS_PROVIDER_INCOMPLETE` when a required
  credential is missing, `409 PAYMENTS_PROVIDER_OFF` when the ceiling does not name it or does not allow the method.
- **Unknown provider or credential name:** `404`.
- **Password again, for credentials only.** `PUT …/credentials/{name}` carries `currentPassword`;
  a wrong one is `400 InvalidCurrentPassword` — the answer the e-mail change already gives, from the
  same extracted check — and nothing is verified or stored. Wrong
  attempts have **their own bucket** (`rl:payment-settings-password:<adminId>`, 5 per 15 minutes) and
  never touch the login limiter, so a typo here cannot lock the admin out of signing in. An admin
  with no password (a Google-only account) gets `409 PASSWORD_CONFIRMATION_UNAVAILABLE` and the
  screen tells them to set a password first, through the existing password-reset flow — the same
  treatment the e-mail change gives those accounts. Switching on, pausing and changing methods need the session only.
- **Rate limit:** credential writes are limited per admin (`rl:payment-settings:`, 10/h).
- **Every change writes a `payment_settings_events` row** with names only.
- **Logging:** the request body of the credential route is never logged, by the route or by any
  error path; the secret contract of RFC 0026 for provider responses is unchanged.

### 7. The backoffice tab

A seventh tab, *Meios de pagamento*, on the billing page (design: the canvas in *References*).

- **Provider card:** name, state chip — *Recebendo* (`active` with a method on), *Sem formas ativas* (`active`,
  no method on), *Pausado*, *Não configurado*, *Desligado pelo operador* (`off`, switch disabled),
  and *Com problema* over any of them when the last verification failed, an envelope is unreadable
  or the configuration is invalid —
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

| State | What the student sees on a payable receivable | Today |
|---|---|---|
| Something is offered | The existing pay buttons, plus a secondary *Falar no WhatsApp* link | Buttons only |
| Nothing offered, a checkout is still open | *Continuar pagamento* | Nothing — the action returns before it looks at the attempt (`pay-action.tsx:200`) |
| Nothing offered, a payments WhatsApp number exists | *Pagar pelo WhatsApp* as the primary action | Nothing |
| Nothing offered, no number | Nothing | Nothing |

The pay buttons themselves are not redesigned: today there is one per offered option, labelled with
its methods, and that stays. The canvas's "Pagar com Pix / Pagar com cartão" pair is illustrative.

Two changes make the second row real:

- **Web.** `PayAction` no longer returns when `payOptions` is empty; it renders the in-progress
  state from `pendingCheckout` first, and falls back to WhatsApp only when there is no live attempt.
- **API.** `POST /v1/me/billing/checkouts` (and the admin on-behalf twins) already hands back the
  open checkout of a receivable. Today it refuses with `400` when no provider offers a method, before
  it looks for one (`gateway-service.ts`). It will look first: an **open checkout of a bound
  provider is handed back even when that provider offers nothing**; creating a *new* one still needs
  an offered method.
- **Statement.** `pendingCheckout` is built from the database alone today, whatever is bound. It will
  be answered **only while its provider is bound** (`paused` or `active`, valid configuration), so
  the web never shows *Continuar pagamento* for an attempt that cannot be reopened and falls through
  to WhatsApp instead. The statement also gains one additive field, `payContact: { whatsapp }` (the
  resolved payments number or `null`), so the statement page and the dashboard's `PaymentDueCard` —
  which issues no request of its own — need no extra call.
- **Backoffice.** `payment-link.tsx` shows the open checkout's link for a paused provider instead of
  rendering nothing.

The WhatsApp link reuses `whatsappLink` with a pre-filled message naming the receivable and its
amount. The student is never told why online payment is unavailable. `PaymentDueCard` and the note
on `billing/page.tsx` shown when nothing is offered follow the same table.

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
- There is **one number**. It serves *Pagar pelo WhatsApp* in the student area; and the landing page's
  WhatsApp cards. The pre-filled contact of a new event is **not** changed: it keeps the brand's
  build-time number.
- **Never saved and cleared are different.** No row means the tenant never touched the setting, and
  the build-time `NEXT_PUBLIC_BRAND_WHATSAPP` is used, so nothing changes on the day this ships. A
  row with `whatsapp = NULL` means an admin cleared it: there is no payments number and the build
  value is **not** brought back.

**`GET /v1/payments/info` — the third anonymous route.** Mounted beside `/events` and the payment
webhook, not under `routes/public/` (that directory means "non-admin, authenticated"):

```json
{ "contact": { "configured": true, "whatsapp": "5519999991155" },
  "online": { "available": true, "methods": ["pix", "card"] } }
```

- It answers **only** what a page needs to draw a payment button: the public number (or `null`) and
  whether online payment is currently offered, with its method names. Never a provider name, a
  state reason (`paused`, `blocked`, a refused credential), the key mode, the application name or
  anything about credentials. An invalid payments configuration answers `available: false`, not an
  error — the route must not be an oracle for the deployment's health.
- IP-keyed `KvRateLimiter` (60 rpm, the events board's limit), `Cache-Control: public, max-age=60`.
- No token is read; the answer is the same for every caller.
- `contact.configured` is `false` only while the setting was never saved; the web then uses its
  build value. `configured: true` with `whatsapp: null` means "no number".
- **The logged-in area** does not call this route: it reads `payContact` from the statement (§8).
- **The landing page** (`apps/web/src/app/page.tsx`) is static build output today and chooses its
  whole section at build time: the WhatsApp cards when the build has a number, the placeholder plans
  otherwise. It stays static, rendered from the build value, and a small client component applies
  the same rule to this route's answer after load: a number → the WhatsApp cards with that number;
  `configured: true` with no number → the placeholder plans; `configured: false` or an unreachable
  API → what the build rendered. A tenant whose build and setting disagree sees the section change
  once after load; that is accepted for a page that changes rarely. The pre-filled contact of a new
  event keeps the brand's build-time number.

### 10. Operations and documentation

- `provision-label.mjs` generates `MASTER_ENCRYPTION_KEY`; `ONLY=secrets` adds it to the existing
  labels. `infra-check` reports it by name and stops listing `PAYMENTS_<PROVIDER>_*`.
- `docs/operations/payments.md` is rewritten around the screen: the go-live is "paste, test, declare
  *Produção*, switch on"; rotating a provider key is *Substituir*; rotating the master key is the four steps of §2.
- `CLAUDE.md` replaces the RFC 0026 secret contract paragraph and the *Payments* command notes.
- **Release order** (per label and environment): provision `MASTER_ENCRYPTION_KEY`
  (`ONLY=secrets`, on a terminal) → deploy → paste the credentials in the screen → keep the two old Worker secrets
  until the next release has been confirmed in that environment, then delete them. No code reads both
  sources; the old secrets are kept only so that rolling the Worker back to the previous version
  still finds what that version reads.
- **Budo staging** is the only environment with a provider bound today, with sandbox credentials.
  Between the deploy and the paste its sandbox payments are unavailable and open sandbox checkouts do
  not settle; this is accepted because no real money is involved.
- **Disposable staging.** `make db-reset-staging` drops every table, so it now also drops the
  provider setup that used to survive as Worker secrets. The reset runbook gains the step "paste the
  sandbox credentials again"; open sandbox checkouts at the time of a reset are abandoned.
- `docs/product/RFCs/0026-*.md` gets a pointer beside R6 and R13 saying RFC 0033 supersedes them.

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
7. **Rotate the master key by asking each admin to paste the credentials again.** Rejected: an
   operator could not rotate alone, and a rotation would cost every school a trip to the provider's
   panel. The re-encrypt action does it inside the Worker.
8. **Record a rejected webhook signature so the screen can alert on it.** Rejected: RFC 0026 answers
   `401` and writes nothing on purpose — an unauthenticated request must not cause a write. The
   screen reports the absence of a signed delivery instead, and the hourly reconcile still settles
   payments while a wrong secret is in place.
9. **A general `encrypted_secrets` key-value table.** Rejected for now: payment credentials need
   their own metadata (provider, hint, who and when) and their own access rule; what is shared is the
   cipher, not the table.

## Implementation Plan

About 11 dev days in six phases. Phases 1–3 are **one release**: Phase 1 alone would leave a
provider with no way to receive its credentials, so they reach `main` together.

### Phase 0 — Cipher and master key (~1 day)
`ISecretCipher`, the AES-GCM adapter, `master-key.ts`, the provisioner (show-once on a TTY, the two rotation commands) and `make setup`
generating the key, unit tests (round trip, wrong binding, wrong purpose, tampered envelope, previous-key
decrypt, malformed key).

### Phase 1 — Schema and settings service (~2 days)
Migration 0037, the repository, the provider descriptor, `provider-settings-service.ts`, the lazy
asynchronous wiring, the ceiling semantics of `PAYMENTS_PROVIDERS`, the computed state. After this
phase the gateway reads its configuration from D1; nothing can be edited yet except by tests.

### Phase 2 — Admin API (~2.5 days)
The provider routes and `reencrypt`, verify-before-store, password confirmation, events, rate
limits, OpenAPI components.

### Phase 3 — Backoffice tab (~2 days)
The tab, desktop and phone, dictionaries, tests. The *Contato para pagamento* field joins the tab in
Phase 4, with its route.

### Phase 4 — WhatsApp setting and fallback (~1.5 days)
The contact setting with its admin route and `GET /v1/payments/info` (§9), the landing page's
client refresh, the checkout reopen rule (§8), then `pay-action.tsx` and `PaymentDueCard.tsx`.

### Phase 5 — Operations (~1 day)
`infra-check`, runbooks, `CLAUDE.md`, the budo staging migration, removal of the retired vars and
secrets from `wrangler.jsonc` and from the Workers.

## Tradeoffs & Risks

| Risk | Mitigation |
|---|---|
| The master key is lost | Credentials become unreadable, not money: the admin pastes them again. Custody outside Cloudflare is a documented operator duty |
| Someone who can deploy the Worker or read its secrets can decrypt | Same exposure as today's Worker secrets; the design improves the database-dump case and worsens none |
| An admin account is taken over | Replacing a credential needs the password again; it cannot read the current one; every change is in `payment_settings_events` |
| A wrong credential is saved | Verify-before-store for the access token; a wrong webhook secret raises no alert (a rejected delivery writes nothing, by RFC 0026's rule) — the card shows "no signed notification since this secret was saved", and the hourly reconcile still settles payments meanwhile |
| Payments wiring now costs a D1 read | One indexed query per request that touches payments, memoised; no decryption on statement reads |
| Two sources of truth during the migration | None: Phases 1–3 ship together and the env secrets stop being read; budo staging (sandbox only) is re-entered by hand |
| A staging reset wipes the provider setup | Documented step in the reset runbook; sandbox only |
| The master key is shown on a terminal once | Only on a TTY, never in CI, never on disk or in a log; the alternative is a key nobody can restore or rotate |
| The ceiling still needs a deploy to open a new label | One-time operator step per label, accepted by the owner for the kill switch it buys |
| A third anonymous route | It returns a number the tenant already publishes and one boolean with method names; rate-limited, cacheable, no token read, no state reason |
| A restore of production into the local replica | Carries envelopes the local master key cannot open — intended: production credentials never reach a workstation |
| The declared key mode is wrong | Unchanged from RFC 0026: it is a declaration; the reconcile run and the screen report it |

## Success Criteria

- An admin enables Mercado Pago on a label with `PAYMENTS_PROVIDERS` allowing it, using only the
  backoffice, and a sandbox Pix payment settles on the ledger. *(Phases 1–3)*
- `SELECT * FROM payment_provider_credentials` and a `backup-d1` dump contain no substring of either
  credential longer than its 4-character hint. *(Phase 1)*
- No API response, log line, error message or `payment_settings_events` row contains a credential
  beyond its 4-character hint. *(Phase 2)*
- Saving a refused access token answers `422` and the previous value still creates checkouts. *(Phase 2)*
- Pausing while a checkout is open: the statement offers no method, the open checkout settles when
  paid. *(Phase 1)*
- With `PAYMENTS_PROVIDERS = none`, a complete and enabled row in the database offers nothing, the
  webhook answers `404` and the reconcile run records nothing. *(Phase 1)*
- With a master key that does not match the stored envelopes, a statement answers `payOptions: []`,
  and the checkout route answers `500` *(Phase 1)*; `GET /v1/payments/info` answers `available: false` *(Phase 4)*.
- After `POST …/reencrypt` with a new master key, removing `…_PREVIOUS` leaves checkouts working. *(Phase 2)*
- While paused, a student with an open checkout gets *Continuar pagamento* and reaches the hosted
  page; a student without one cannot create a checkout. *(Phase 4)*
- Clearing the number in the backoffice on a tenant that has a build-time number leaves the student
  with no WhatsApp action. *(Phase 4)*
- An envelope moved to another `(provider, name)` row fails to decrypt. *(Phase 0)*
- With `MASTER_ENCRYPTION_KEY_PREVIOUS` set, envelopes written under the old key still decrypt and
  new writes use the new one. *(Phase 0)*
- A payable invoice with nothing offered and a tenant WhatsApp number shows *Pagar pelo WhatsApp*
  with the receivable in the message; without a number it shows nothing. *(Phase 4)*
- `GET /v1/payments/info` answers without a token, and its `online` object is identical for a paused provider,
  an unconfigured one and an invalid configuration (`available: false`). *(Phase 4)*
- Changing the number in the backoffice changes the student area, and the landing page on its next
  load, with no deploy. *(Phase 4)*
- The tab is usable at 390 px wide without horizontal page scroll. *(Phase 3)*
- Replacing a credential with a wrong password answers `400` and stores nothing; six wrong attempts
  are limited without affecting the login limiter; a Google-only admin gets `409`. *(Phase 2)*
- With a method offered, the student sees the pay buttons and the secondary WhatsApp link. *(Phase 4)*
- A token of a different provider account is refused while a checkout is open, and needs the
  explicit confirmation otherwise. *(Phase 2)*
- A refund refused by the provider does not change the provider's chip. *(Phase 2)*
- With `PAYMENTS_PROVIDERS = none` and an open checkout in the database, the statement answers no
  `pendingCheckout` and the student gets the WhatsApp action. *(Phase 4)*
- `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage` passes. *(Phases 3–4)*

## Open Questions

### Open Decisions

1. **Does the WhatsApp action appear for a tenant that never enabled online payment?** With §8 as
   written, a tenant whose build carries a WhatsApp number (budo production today, with
   `PAYMENTS_PROVIDERS = none`) shows *Pagar pelo WhatsApp* on every payable invoice and on the
   dashboard card from the first deploy, pointing at its general contact number, with no admin
   action. RFC 0026 §7 says those render nothing in that case.
   - (a) Yes, from the first deploy, using the build-time number until one is saved.
   - (b) Opt-in: the action appears only after an admin saves a payments number in the backoffice;
     the build-time number is never used for it.

### Resolved Decisions

- **This RFC supersedes RFC 0026's R6 ("no configuration screen") and R13 (secrets and key mode in
  the deployment config)**, as a consequence of the two decisions below. — product owner, 2026-12-22.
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
  2026-12-22. It also feeds the landing page's WhatsApp cards; the pre-filled contact of a new event keeps the
  brand's build-time number. — product owner, 2026-12-22.
- **A public route may expose payment information** needed to draw a payment button, the WhatsApp
  number included. — product owner, 2026-12-22. *Technical, conductor:* it is
  `GET /v1/payments/info`, limited to the number, availability and method names.
- **An admin with no password must set one before replacing a credential**; the confirmation is
  not skipped for Google-only accounts. — product owner, 2026-12-22.
- **On a phone, the "what the student sees" preview sits at the end of the page.** — product owner,
  2026-12-22.
- **The page must work on a phone.** — product owner, 2026-12-22.
- **Paying for a plan from the landing page is out of this RFC.** — proposed by the conductor,
  2026-12-22; the owner asked for the recommendation and did not object.
- *Technical, conductor:* a provider the ceiling names but nobody configured is quiet instead of an
  invalid configuration (loud only with open checkouts); no runtime call flags credentials as refused;
  a token of another provider account is a guarded change; `MASTER_ENCRYPTION_KEY` does not gate a
  deploy; the statement carries the payments contact; the master key is shown once on a terminal at generation and rotated with a
  re-encrypt action; a paused provider still hands back its open checkout; never-saved and cleared
  contact are distinct; the landing page stays static and refreshes the number client-side; per-purpose keys are derived with HKDF; the envelope is a single versioned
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
