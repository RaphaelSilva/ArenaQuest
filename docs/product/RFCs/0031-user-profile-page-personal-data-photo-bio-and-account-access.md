# RFC 0031: User profile page: personal data, photo, bio and account access in one place

**Date:** 2026-12-19
**Status:** Draft
**Author:** raphaelsilva
**Affected:**
- `apps/web/src/app/(protected)/profile/page.tsx` (new — the profile page at `/profile`: photo, personal data, *Sobre mim*, the *Financeiro* and *Senha* cards)
- `apps/web/src/app/(protected)/settings/page.tsx` (removed — its password form moves into the dialog and nothing replaces the page)
- `apps/web/src/app/(protected)/billing/page.tsx`, `use-checkout-return.ts`, `__tests__/` (moved, unchanged, from `settings/billing/` — billing is served at `/billing`; its back link returns to `/profile`). The `settings/` folder is deleted: `/settings` and `/settings/billing` no longer resolve, with no redirect
- `packages/shared/domain/billing/web-path.ts` (new — `WEB_BILLING_PATH = '/billing'`, the one place the address is written)
- `apps/api/src/core/billing/billing-service.ts` (the reminder e-mails' pay link), `apps/api/src/core/payments/gateway-service.ts` (the checkout return address) — both build `${WEB_BASE_URL}` + `WEB_BILLING_PATH`
- `apps/web/src/components/billing/standing-banner.tsx`, `apps/web/src/components/dashboard/PaymentDueCard.tsx` (link to `/billing`); `apps/web/src/lib/post-login-destination.ts` (comment only — the rule is path-agnostic)
- `apps/web/src/app/robots.ts` (`/settings` leaves the disallowed paths; `/profile` and `/billing` join them)
- `apps/api/test/**` and `apps/web/src/**/__tests__/**` that assert the billing address, including the three recorded `apps/api/test/fixtures/mercadopago/preference-*.json`
- `CLAUDE.md`, `docs/operations/payments.md`, `docs/product/FEATURES.md` (the billing address they quote)
- `apps/web/src/components/profile/ProfileForm.tsx`, `AvatarField.tsx`, `AccountCards.tsx`, `ChangePasswordDialog.tsx` (new — the page's four blocks; the dialog carries today's password form unchanged)
- `apps/web/src/components/layout/nav.tsx` (the *Configurações* link becomes a profile chip — photo or initials plus first name — on desktop and in the phone top bar; the drawer entry is renamed *Perfil*)
- `apps/web/src/context/profile-context.tsx` (new — the caller's profile, loaded once per session and shared by the nav chip and the page)
- `apps/web/src/lib/profile-api.ts` (new — `getProfile`, `updateProfile`, avatar `presign` / `finalize` / `remove`, e-mail change); `apps/web/src/lib/api-types.gen.ts` (regenerated)
- `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts` (new `profile.*` keys, `layout.nav.settings` → `layout.nav.profile`; identical keys)
- `apps/api/migrations/0035_create_user_profiles.sql` (new — `user_profiles`: phone, bio, avatar columns)
- `apps/api/migrations/0036_create_email_change_requests.sql` (new — Phase 3 only)
- `packages/shared/types/entities.ts` (`Entities.Identity.Profile` redefined to match the table; it has no consumer today)
- `packages/shared/ports/i-user-profile-repository.ts` (new), `i-email-change-repository.ts` (new, Phase 3), `i-storage-reference-repository.ts` (an `avatar` reference kind)
- `packages/shared/domain/profile/limits.ts` (new — name and bio bounds, the avatar ceiling read from the media table), `packages/shared/domain/contact/phone.ts` (new — `normalizePhone`)
- `packages/shared/domain/storage/key-owners.ts` (registers `user_profiles.avatar_key` and `avatar_pending_key`; parses the `avatars/` prefix)
- `apps/api/src/adapters/db/d1-user-profile-repository.ts` (new), `d1-storage-reference-repository.ts` (resolves avatar keys), `d1-email-change-repository.ts` (new, Phase 3)
- `apps/api/src/controllers/profile.controller.ts` (new), `apps/api/src/routes/me/profile.ts` (new), `apps/api/src/routes/me/index.ts`, `apps/api/src/container.ts` (wiring, the `rl:avatar:` and `rl:email-change:` limiters)
- `apps/api/src/routes/auth/email-change.ts` (new, Phase 3 — the anonymous confirmation route)
- `apps/api/src/jobs/sweep-pending-avatars.ts` (new — abandoned avatar uploads, in the daily run)
- `apps/api/src/openapi/components/entities.ts` (the `Profile` schema)

---

## Summary

Replace the *Configurações* page — today a link to billing and a password form — with a **profile
page for the logged-in user, at its own address `/profile`**: a photo, the personal data (name,
phone, e-mail), a short *Sobre mim* text, a card that opens *Financeiro* and a card that opens the
password change **in a dialog**. `/settings` disappears altogether: billing, its only other
tenant, moves to `/billing`. The page is one design at every width: two columns on a desktop, one column on a phone, with the same
blocks in the same order. Behind it, the API gains what it does not have at all today — a profile
the caller can read and write (`GET` / `PATCH /v1/me/profile`), a photo upload on the existing
`presign → PUT → finalize` lifecycle, and a confirmed e-mail change. The most important consequence:
a user can correct their own name, phone, photo and e-mail without asking an admin, and the web
finally knows the user's name after a page reload.

## Motivation

A user of ArenaQuest has an account but no profile. Everything personal is fixed at registration or
editable only by an admin, and two of the fields the product owner asked for do not exist anywhere.

| Case | Today | Covered by this RFC? |
|---|---|---|
| A student's name was typed wrong at registration | Only an admin can change it (`PATCH /v1/admin/users/{id}`) | Yes — `PATCH /v1/me/profile` |
| The school needs a phone number for a student | No column, no field | Yes — `phone` |
| A student wants a photo instead of nothing | No avatar anywhere in the product | Yes — avatar upload |
| A student wants to say who they are | No field | Yes — `bio` (*Sobre mim*) |
| A student changes e-mail address | Nobody can change it — not even an admin (the admin update schema has no `email`) | Yes — Phase 3, confirmed by a link |
| Open billing from the account page | A link inside *Configurações* | Yes — the *Financeiro* card, to billing's new address `/billing` |
| The student's billing lives under an address called *settings* | `/settings/billing`, a child of a page that is going away | Yes — `/billing`, mirroring `/admin/billing` |
| Change the password | A form that takes the whole page | Yes — same form, in a dialog |
| The web shows the user's name after a reload | It cannot: the session is rebuilt from the token's claims, which carry no name (`apps/web/src/context/auth-context.tsx:42` sets `name: ''`) | Yes — the profile is loaded once per session |
| A Google-only account opens *Alterar senha* | The form asks for a current password the account does not have, and can never succeed | Yes — the card says so instead of opening a dead form |

The page is also used on phones more than on desktops by students, so **the phone layout is part of
the design, not an afterthought** (owner requirement, 2026-12-19).

## Goals & Non-Goals

**Goals**
- One page, at **`/profile`**, titled *Perfil*, holding: profile photo, name, phone, e-mail,
  *Sobre mim*, access to *Financeiro*, access to the password change. The address says what the
  page is.
- **No `/settings` left.** The old page is removed and billing moves from `/settings/billing` to
  `/billing` (§9), with **no redirect** from either old address: every link the product renders or
  mails is updated, and an old bookmark is not worth a compatibility route.
- The page works at 390 px exactly as designed: one column, 44 px touch targets, a full-width save
  button, the password dialog inside the viewport.
- The caller reads and writes **only their own** profile. No route in this RFC takes a user id.
- The photo follows the upload lifecycle the product already trusts — presigned PUT, verified on
  finalize against the shared media limits — under its own key prefix.
- An e-mail change is never applied on the user's word alone: it takes the current password and a
  link sent to the new address.
- The password change keeps its endpoint, rules and messages; only its container changes.

**Non-Goals**
- **Showing the photo or the bio to anyone else** — comments, notes, the leaderboard, the admin user
  detail. This RFC stores them and shows them to their owner. Who else sees them is *Open
  Questions §1*; it changes the privacy model and is decided on its own.
- Changing another user's profile. Admin user management is untouched.
- Setting a first password on a Google-only account. That account uses *Esqueci minha senha*, which
  already works without a current password; the profile only points to it.
- Time zone, language or notification preferences. `users.timezone` stays where it is.
- Server-side image processing. The Worker stores what the browser sends; the browser resizes (§6).
- Changing the billing page itself. It moves to a new address and its back link changes; its
  content, its checkout flow and the API routes under `/v1/me/billing` are untouched.
- Deleting an account, or exporting its data.
- A guard against leaving the page with unsaved changes.

## Current State (for reference)

- **Page.** `apps/web/src/app/(protected)/settings/page.tsx` renders a title, a card linking to
  `/settings/billing` (lines 122–131) and the password form (current, new, confirm) with its
  validation and toast. `/settings/billing` links back to `/settings`
  (`settings/billing/page.tsx:326`). The four billing reminder e-mails link to
  `${WEB_BASE_URL}/settings/billing`.
- **Navigation.** `apps/web/src/components/layout/nav.tsx` lists *Configurações* as the last text
  link on desktop and in the phone drawer. Nothing in the bar identifies the user.
- **API.** The only self-service account route is `POST /v1/me/change-password`
  (`apps/api/src/routes/me/account.ts`, `AccountController.changePassword`), which verifies the
  current password and revokes the other sessions. There is no route that returns the caller's own
  record: the web gets `{ id, name, email, roles }` in the login response and, after a reload,
  rebuilds the user from the JWT claims (`sub`, `email`, `roles`).
- **Schema.** `users` is `id, name, email (UNIQUE), password_hash, status, created_at`
  (migration 0001) plus `timezone` (0023). No phone, no bio, no avatar.
  `Entities.Identity.Profile` (`packages/shared/types/entities.ts`) declares `bio` and `avatarUrl`
  but nothing implements or reads it — it is only named by the unimplemented `IDatabaseAdapter`
  sketch.
- **Who can edit what.** `IUserRepository.update` accepts `name`, `status` and roles; the admin
  update schema (`apps/api/src/routes/admin/users.ts`) matches. E-mail is immutable after creation.
- **Google accounts.** `GoogleOAuthController.resolveUser` creates the user with
  `passwordHash: ''`, so `changePassword` rejects every attempt with `InvalidCurrentPassword`.
- **Uploads.** Image types and the 5 MB ceiling live in `packages/shared/domain/media/limits.ts`.
  Every stored key belongs to a registered column (`STORAGE_KEY_OWNERS`,
  `packages/shared/domain/storage/key-owners.ts`, RFC 0018), and three prefixes exist: `topics/`,
  `events/`, `submissions/`. Files are served through presigned GET URLs, never a public base.
- **User removal.** `DELETE /v1/admin/users/{id}` is a soft delete (status `inactive`), so a
  profile row is never orphaned by it.

## Proposed Design

The design was drawn on a canvas and is the reference for layout, spacing and copy. It uses the
app's own tokens (`--aq-*` from `apps/web/src/app/globals.css`, DM Sans and Space Grotesk) and its
Portuguese strings, so it is implemented with the existing inline-style conventions, not restyled.

| Artboard | What it shows |
|---|---|
| [Perfil](https://claude.ai/artifact/UNrpARrpHHCBqmRHePJNG1#artboard-Main) | The page at 1280 px |
| [Modal · Alterar senha](https://claude.ai/artifact/UNrpARrpHHCBqmRHePJNG1#artboard-SenhaModal) | The password dialog alone |
| [Perfil · Celular](https://claude.ai/artifact/UNrpARrpHHCBqmRHePJNG1#artboard-Mobile) | The same page at 390 px |
| [Perfil · Celular · Alterar senha](https://claude.ai/artifact/UNrpARrpHHCBqmRHePJNG1#artboard-MobileSenha) | The dialog over the page on a 390 × 844 screen |

The two phone artboards render the desktop artboard's own markup at 390 px — there is one layout,
not two — which is the property the implementation must keep.

### 1. Page anatomy

```
┌ nav ─ logo · links ······························· (MT) Marina · theme · Sair ┐
│ Perfil                                                                        │
│ Seus dados, sua foto e o acesso à sua conta.                                  │
│ ┌ form card ───────────────────────────────┐  ┌ Financeiro ───────────── › ┐  │
│ │ (photo)  Name            [Trocar foto]   │  │ Seu contrato, suas faturas… │  │
│ │          e-mail          [Remover]       │  └─────────────────────────────┘  │
│ ├──────────────────────────────────────────┤  ┌ Senha ──────────────────────┐  │
│ │ Dados pessoais                           │  │ Ao trocar, outras sessões…  │  │
│ │ [Nome]            [Telefone]             │  │ [      Alterar senha      ] │  │
│ │ [E-mail                                ] │  └─────────────────────────────┘  │
│ ├──────────────────────────────────────────┤                                   │
│ │ Sobre mim                                │                                   │
│ │ [textarea                    ]   95 / 280│                                   │
│ ├──────────────────────────────────────────┤                                   │
│ │                    [Salvar alterações]   │                                   │
│ └──────────────────────────────────────────┘                                   │
└───────────────────────────────────────────────────────────────────────────────┘
```

- **One form, one save.** Name, phone and *Sobre mim* are saved together by *Salvar alterações*.
  The button is disabled until a field differs from the loaded profile and while a save is in
  flight. Field errors render under their field; a successful save shows *Alterações salvas* in the
  card footer as a `role="status"` message, which clears on the next edit.
- **The photo is not part of that form.** *Trocar foto* and *Remover* act immediately (§6), because
  an upload that waits for a save button is an upload users lose.
- **The header block mirrors the saved profile**, not the fields being typed: the name and e-mail
  beside the photo change when a save succeeds. (The canvas mirrors keystrokes for convenience; the
  product does not.)
- ***Financeiro*** is a whole-card link to `/billing` (§9), with the subtitle the current link
  already uses (`dict.settings.billingLink.subtitle`).
- ***Senha*** shows the consequence (*Ao trocar, outras sessões abertas serão desconectadas.*) and
  one button. When the profile says `hasPassword: false` (a Google-only account) the button is
  replaced by a line of text — *Você entra com o Google. Para criar uma senha, use "Esqueci minha
  senha" na tela de login.* — and no dialog opens.
- **Single `<h1>`** (*Perfil*); the card titles are `<h2>`. Every input has a visible `<label>`.

### 2. Phone, tablet and desktop

The page is fluid. There are no separate phone components and no user-agent checks.

| Width | Layout |
|---|---|
| ≥ ~930 px (the form's 560 px minimum + gap + the 300 px side column fit) | Two columns: the form card grows, the account cards keep ~300 px. Container `max-width: 1080px`. |
| below that | One column, in source order: form card, *Financeiro*, *Senha*. The side column wraps under the form by `flex-wrap`, with no breakpoint of its own. |
| < 768 px (`md`, the bar's existing breakpoint) | The link row is replaced by the hamburger, as today. The top bar is hamburger · logo · profile chip. |
| ≤ 560 px | Card padding 28 → 20 px and page gutter 24 → 16 px; *Nome* and *Telefone* stack (the grid is `repeat(auto-fit, minmax(min(240px, 100%), 1fr))`); *Trocar foto* / *Remover* take a full row and share it; *Salvar alterações* is full width. |

Rules that hold at every width:

- Inputs and buttons are at least 44 px tall. Body text is 14 px, labels 12 px in `--aq-text2`
  (`--aq-text3` fails contrast on the card surface in both themes and is not used for text).
- The photo and the name stay side by side down to 360 px; a long name or e-mail wraps
  (`overflow-wrap: anywhere`) instead of pushing the layout.
- Nothing scrolls sideways at 360 px.
- Both themes (`data-theme` dark / light) use the same markup and only `--aq-*` tokens; the canvas
  carries a theme switch for review.

### 3. The password dialog

The form that fills the page today moves, unchanged in behaviour, into `ChangePasswordDialog`:
the three fields, the show / hide toggle, the validations (`errorRequired`, `errorMinLength`,
`errorNoDigit`, `errorMismatch`, `errorCurrentInvalid`, `errorGeneral`), the loading state and the
call to `POST /v1/me/change-password`. Existing dictionary keys under `settings.changePassword.*`
are reused as they are.

- `role="dialog"`, `aria-modal="true"`, labelled by its title. Focus moves to *Senha atual* on
  open, is trapped inside while open, and returns to *Alterar senha* on close.
- It closes on *Cancelar*, on the × button, on `Esc` and on a successful save — which also shows
  the existing success toast (*Senha alterada com sucesso!*). A click on the backdrop does **not**
  close it: three typed passwords are too easy to lose that way.
- Closing discards what was typed. Reopening starts empty.
- Width `min(440px, 100% − 40px)`, centred; taller than the viewport, the overlay scrolls. On a
  390 px phone it is 350 px wide and its two buttons still fit on one row. The page behind does not
  scroll while it is open.

### 4. Data model

One row per user, created on first write, in a table of its own (*Alternatives §1*):

```sql
-- Migration 0035
CREATE TABLE IF NOT EXISTS user_profiles (
  user_id             TEXT NOT NULL PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  phone               TEXT,                      -- digits only, 10–15, or NULL
  bio                 TEXT NOT NULL DEFAULT '',  -- plain text, at most 280 characters
  avatar_key          TEXT,                      -- the live photo, or NULL
  avatar_type         TEXT,
  avatar_size_bytes   INTEGER,
  avatar_pending_key  TEXT,                      -- an upload presigned but not finalized
  avatar_pending_type TEXT,
  avatar_pending_at   TEXT,
  updated_at          TEXT NOT NULL DEFAULT (datetime('now'))
);
```

- A user with no row has `phone: null`, `bio: ''` and no photo; reads `LEFT JOIN` and never insert.
- `name` and `email` stay on `users`. The profile write updates `users.name` through the existing
  `IUserRepository.update`, which already refuses the `system` user.
- **Phone** is stored as digits. `normalizePhone` (`packages/shared/domain/contact/phone.ts`) shares
  `normalizeWhatsapp`'s rule — strip non-digits, accept 10 to 15 — so the web validates with the
  function the API enforces. The page shows it formatted; the API returns digits.
- **Bio** is plain text, not Markdown: it is trimmed, control characters other than a line break are
  removed, and it is rendered as text. No sanitiser is needed because no markup is ever interpreted.
- `Entities.Identity.Profile` becomes `{ userId, phone, bio, avatar: { key, type, sizeBytes } | null,
  updatedAt }`, and `IUserProfileRepository` exposes `get`, `upsert`, `setPendingAvatar`,
  `promotePendingAvatar`, `clearAvatar` and `listStalePending`.
- `packages/shared/domain/profile/limits.ts` holds `PROFILE_NAME_MIN = 2`, `PROFILE_NAME_MAX = 80`,
  `PROFILE_BIO_MAX = 280`, and `AVATAR_MAX_BYTES`, **read from** `MEDIA_SIZE_LIMIT_BYTES` — the media
  table stays the single source of truth for a byte ceiling.

### 5. HTTP surface

All under `/v1/me`, behind the sub-app's `authGuard`, for any role. No route takes a user id; the
subject is always the token's `sub`. Every response carries `Cache-Control: private, no-store`.

```
GET    /v1/me/profile                    → 200 Profile
PATCH  /v1/me/profile                    → 200 Profile          { name?, phone?, bio? }   (strict)
POST   /v1/me/profile/avatar/presign     → 200 { uploadUrl, expiresAt }
POST   /v1/me/profile/avatar/finalize    → 200 Profile
DELETE /v1/me/profile/avatar             → 200 Profile          (idempotent)
POST   /v1/me/change-password            unchanged
```

```ts
interface Profile {
  id: string;
  name: string;
  email: string;
  phone: string | null;        // digits
  bio: string;
  avatarUrl: string | null;    // presigned GET, 1 h
  hasPassword: boolean;        // false for an account created through Google and never given one
  pendingEmail: string | null; // Phase 3: an e-mail change waiting for its confirmation link
}
```

`PATCH` rules — the body is a **strict** Zod object, so an unknown key (`email`, `status`, `roles`)
is a `400`, never silently dropped:

| Field | Rule | On failure |
|---|---|---|
| `name` | trimmed, 2–80 characters | `400 BadRequest`, `meta.field = 'name'` |
| `phone` | `null` or `''` clears it; otherwise `normalizePhone` must return 10–15 digits | `400`, `meta.field = 'phone'` |
| `bio` | trimmed, at most 280 characters after normalisation | `400`, `meta.field = 'bio'` |

Only the fields present are written; an empty body is a `400`. Validation uses `@ValidateBody` and
the controller returns a `ControllerResult`, like every other controller.

### 6. The photo

The lifecycle is the events flyer's and the submissions', reduced to one object per user.

1. **In the browser.** The chosen file is centre-cropped to a square, scaled to at most 512 px and
   re-encoded as JPEG before anything is requested. A phone photo of several megabytes becomes a
   file of a few tens of kilobytes, which matters because the nav chip loads it on every page. A
   file that is not `image/jpeg`, `image/png` or `image/webp`, or that the browser cannot decode,
   is refused with a message and nothing is uploaded.
2. **`presign`** — body `{ fileName, contentType, sizeBytes }`. The type must be in
   `IMAGE_MEDIA_TYPES` and the size at most `AVATAR_MAX_BYTES` (`400` otherwise). The key is
   `avatars/{userId}/{uuid}-{sanitizeFileName(fileName)}`. An earlier pending object is deleted, the
   three `avatar_pending_*` columns are set, and a presigned PUT comes back. Rate limit
   `rl:avatar:` — 10 per hour per user, `429` beyond it.
3. **`PUT`** — the browser uploads straight to storage.
4. **`finalize`** — the stored object's length must equal the declared size and stay under the
   ceiling, its type must match when storage reports one, and its first bytes must carry a JPEG,
   PNG or WebP signature (`readHead`, as submissions do). On a mismatch the object and the pending
   columns are cleared — `422 UPLOAD_MISMATCH`. On success the pending key is promoted to
   `avatar_key` **in one statement**, and only then is the displaced object deleted; the reverse
   order would destroy a live photo on a failed write. No pending upload → `409 AVATAR_NOT_PENDING`.
   Until finalize succeeds the previous photo keeps being shown.
5. **`DELETE`** clears the columns, then deletes both objects. With no photo it is a `200`.

**Serving.** `avatarUrl` is a presigned GET with a one-hour life, like every other stored file; there
is no public bucket path. `ProfileContext` reloads the profile when the tab regains focus with a URL
older than 50 minutes, and the `<img>` falls back to the initials on error, so an expired URL shows
initials for a moment rather than a broken image.

**Storage registry (RFC 0018).** `user_profiles.avatar_key` and `user_profiles.avatar_pending_key`
are added to `STORAGE_KEY_OWNERS`; `parseStorageKey` learns the `avatars/` prefix; the storage
reference port gains `kind: 'avatar' | 'avatar-pending'` with the owner's id and name, so the admin
storage audit names the owner of an avatar object instead of calling it an orphan.

**Abandoned uploads.** The daily `scheduled()` run gains `sweep-pending-avatars.ts`, beside the
submissions sweep and in its own `finally`: pending keys older than 24 hours are cleared with their
objects, in batches of 100, logging counts only. It is a plain function in `src/jobs/`;
`src/index.ts` still exports nothing but handlers.

**Without a photo** the circle shows the initials — first letter of the first and of the last word
of the name — on `--aq-accent`. That is also what the nav chip shows.

### 7. Navigation

- **Desktop.** The *Configurações* text link is removed from the link row. At the right of the bar,
  before the theme toggle and *Sair*, a chip shows the photo (or initials) and the first name, links
  to `/profile`, and carries `aria-current="page"` there.
- **Phone.** The top bar becomes hamburger · logo · chip. In the drawer, the *Configurações* entry is
  renamed *Perfil*; nothing else in the drawer changes.
- **Loading.** Until the profile arrives the chip shows a neutral circle and no name; it never shows
  an e-mail address in the bar.
- `ProfileContext` is mounted in `(protected)/layout.tsx`, fetches `GET /v1/me/profile` once after
  the access token is available, and exposes `profile`, `refresh()` and `setProfile()`. The auth
  context is not changed: roles and identity still come from the token.

### 8. E-mail change (Phase 3)

Until Phase 3 ships, the *E-mail* field is read-only with its helper line (*É com este e-mail que
você entra na plataforma.*).

The e-mail is the login identifier, the destination of a password reset and of the billing
reminders. An unverified change would let a typo lock a user out and let a hijacked session take an
account for good, so the change is a request, not a write:

```
POST   /v1/me/email-change               { newEmail, currentPassword }   → 202
DELETE /v1/me/email-change                                               → 204   (cancels a pending one)
POST   /v1/auth/confirm-email-change     { token }                       → 200   (anonymous)
```

```sql
-- Migration 0036
CREATE TABLE IF NOT EXISTS email_change_requests (
  token_hash   TEXT    NOT NULL PRIMARY KEY,
  user_id      TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  new_email    TEXT    NOT NULL,
  expires_at   INTEGER NOT NULL,
  consumed_at  INTEGER,
  created_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_email_change_requests_user_id ON email_change_requests (user_id);
```

- **Request.** The current password is verified (`400 InvalidCurrentPassword`). An account with no
  password answers `409 EMAIL_CHANGE_UNAVAILABLE` — its identity is its Google account, and the
  page shows the field read-only with that explanation. Otherwise any earlier request of the user
  is invalidated, a token is stored hashed (the password-reset table's shape, one-hour life) and a
  link to `${WEB_BASE_URL}/auth/confirm-email?token=…` is mailed **to the new address** through
  `IMailer`. The answer is `202` whether or not the address already belongs to another account — in
  that case no mail is sent — so the route is not an enumeration oracle. Rate limit
  `rl:email-change:`, 3 per hour per user.
- **Pending.** `pendingEmail` is returned by `GET /v1/me/profile`; the page shows, under the field,
  *Enviamos um link para {novo}. Seu e-mail continua {atual} até você confirmar.* with a *Cancelar*
  action.
- **Confirm.** The route sits under `/auth`, beside `activate` and `reset-password`, with their
  IP-keyed rate limit: it has no role, it has a token. A valid token updates `users.email`, is
  consumed, **revokes every refresh token of the user** (the access token's `email` claim is stale
  for at most its 15 minutes), and a notice is mailed to the *old* address. An unknown, used or
  expired token is `400 InvalidToken`; an address taken in the meantime is `409 EMAIL_TAKEN`, and
  the request is consumed.
- `oauth_accounts` is not touched: a Google link is resolved by the provider's `sub`, so the user
  keeps signing in with Google after the change.
- No token, address or password reaches a log line.

### 9. Addresses: `/profile`, `/billing`, and no `/settings`

| Today | After |
|---|---|
| `/settings` — billing link and password form | removed; the profile is at `/profile` |
| `/settings/billing` — the student's statement and checkout | `/billing` |

- **The move is a move.** `settings/billing/page.tsx`, `use-checkout-return.ts` and their tests go
  to `(protected)/billing/` as they are. The only edit inside the page is its back link, which
  returns to `/profile` and reads *Voltar para o perfil* (`backLink`, both dictionaries). The
  `settings/` folder is then empty and is deleted.
- **One constant.** `WEB_BILLING_PATH = '/billing'` lives in
  `packages/shared/domain/billing/web-path.ts` and is read by everything that names the address,
  so the next move is a one-line change instead of a search:
  - the API's two builders — the pay line of the four billing reminders
    (`billing-service.ts`, today `…/settings/billing`) and the provider's return address
    (`gateway-service.ts`, today `…/settings/billing?checkout=…`);
  - the web's links — the *Financeiro* card, `standing-banner.tsx`, `PaymentDueCard.tsx`.
- `post-login-destination.ts` accepts any same-origin path, so a payer returning to
  `/billing?checkout=…` without a session is still brought back after signing in; only its comment
  and its test name the address.
- `robots.ts` drops `/settings` from the disallowed paths and adds `/profile` and `/billing`.
- **No redirect, from either old address** (owner decision). What that costs, stated plainly:
  - A reminder e-mail delivered before the release links to `/settings/billing` and now lands on
    the not-found page. The next reminder of the same invoice carries the new link, and the
    statement is one tap away from the dashboard's payment card.
  - A checkout open at the moment of the release returns the payer to the old address. **The
    payment is not affected** — it is confirmed by the provider's webhook and by the hourly
    reconciliation, never by the return page; only the "confirming your payment" screen is missed.
    Today a provider is bound on `budo` staging alone, with sandbox credentials; every production
    environment is `PAYMENTS_PROVIDERS = none`.
- The API and the web are released by the same deploy run, API first, so for the minutes between
  the two a freshly built link can point at a page the web does not serve yet. Accepted.

## Alternatives Considered

1. **Columns on `users` instead of `user_profiles`.** One table fewer and no join. Rejected: it adds
   ten columns — six of them upload bookkeeping — to the table every auth path selects by name, and
   `D1UserRepository` would have to carry them through `findById`, `list` and the admin DTOs that do
   not want them. A 1:1 table keeps the identity record small and the profile port independent.
2. **Keeping the page at `/settings`.** The first draft did, to avoid touching anything that names
   that address. Rejected by the product owner (2026-12-19): a page titled *Perfil* should live at
   `/profile`, in the app and in the code (`(protected)/profile/page.tsx`).
3. **Password change as its own page (`/profile/password`).** A real address and a back button.
   Rejected: the owner asked for a dialog, the form is three fields, and a page adds a navigation
   step to an action that ends where it started.
4. **Public avatar URLs under `R2_PUBLIC_BASE`.** No expiry to manage and cacheable. Rejected: no
   stored file in the product is public today, a face is personal data, and an unguessable key is
   not access control. Revisit only if *Open Questions §1* puts photos on a high-volume listing.
5. **Serving the photo through an API route (`GET /v1/me/avatar`).** Rejected: the web authenticates
   with a bearer token held in memory, which an `<img src>` cannot send.
6. **Resizing in the Worker.** Rejected: no image codec is available without a new dependency or a
   paid image service; the browser already has one. The API still enforces type, size and signature
   on what arrives.
7. **Applying an e-mail change immediately, behind the current password only.** Simpler, no mail.
   Rejected: a mistyped address becomes the only way into the account, with no way back.
8. **Bio as Markdown.** Consistent with notes. Rejected: a 280-character self-description does not
   need formatting, and plain text removes a sanitising step and a rendering surface.
9. **Leaving billing at `/settings/billing`.** The second draft did: the address is built in the
   API and already sits in delivered e-mails. Rejected by the product owner (2026-12-19): it keeps
   a `settings/` folder alive for a single page that is not a setting.
10. **Billing under the profile, `/profile/billing`.** Rejected: billing is opened from the
    dashboard, from the standing banner, from e-mails and from the payment return, not only from
    the profile; `/billing` is its own area and mirrors `/admin/billing`.
11. **A redirect from the old addresses.** It would keep delivered e-mails and bookmarks working.
    Rejected by the product owner (2026-12-19): no compatibility routes; the cost is in §9.
12. **A separate phone layout.** Rejected: the canvas shows the single fluid layout holding at
   390 px; two layouts would have to be kept in step forever.

## Implementation Plan

About **8.5 dev days** in three phases, each shippable on its own. The milestone and its task files
are written after this RFC is approved (`write-feature`, `write-tasks`).

### Phase 1 — Profile data, the page and the addresses (~4 days, API then web)

Migration 0035, the port and its D1 adapter, `GET` / `PATCH /v1/me/profile` (`avatarUrl` and
`pendingEmail` always `null`), the shared limits and `normalizePhone`. On the web: the new
`/profile` route with the page layout at every width, `ProfileForm`, `AccountCards`, `ChangePasswordDialog` (moving the existing form),
`ProfileContext`, the nav chip with initials, the dictionary keys. The photo row shows initials with
no buttons; *E-mail* is read-only. In the same release, §9: `WEB_BILLING_PATH`, the billing folder
moved to `/billing`, the two API builders, the web links, `robots.ts`, the specs and fixtures that
assert the address, the three documents that quote it, and the `settings/` folder deleted.

### Phase 2 — Photo (~2.5 days, API then web)

Presign / finalize / delete, the `rl:avatar:` limiter, the storage registry and reference kind, the
daily sweep. On the web: `AvatarField` with the client-side crop and resize, upload progress and
errors, the photo in the nav chip, the expiry refresh.

### Phase 3 — E-mail change (~2 days, API then web)

Migration 0036, the request / cancel / confirm routes, the two mails, the `rl:email-change:`
limiter. On the web: the editable field with its password prompt, the pending state, the
`/auth/confirm-email` page. Can be dropped from the milestone without touching Phases 1–2
(*Open Questions §2*).

## Tradeoffs & Risks

| Risk | Mitigation |
|---|---|
| The product starts holding a phone number and a face — personal data it did not hold before | Both are optional, owner-only in this RFC, removable by the owner at any time (*Remover*, clearing the field), never logged, and served only through short-lived signed URLs. Backups already cover D1; the manual media mirror already covers the bucket. |
| On a phone, *Financeiro* and *Senha* sit below a long form | The form is the page's purpose and is ~900 px tall at 390 px. Billing is also reached from every reminder e-mail. *Open Questions §4* keeps the order reviewable. |
| A signed photo URL expires while the app is open | Focus-triggered refresh at 50 minutes, initials on image error. |
| Client-side resize produces a poor crop for an off-centre face | Accepted for v1: the crop is centred, and the user can replace the photo at once. A crop tool is a later refinement, not a blocker. |
| The profile fetch adds one request to every session start | One small `no-store` request, made once per session, that also replaces the missing name. |
| A user changes their name to impersonate staff | Same exposure as today's registration, which already accepts any name. Out of scope; noted. |
| E-mail change depends on outbound mail | Same dependency as password reset. On an environment whose `MAIL_DRIVER` is not `resend` the link is only printed by the console adapter, which is correct for local and wrong for a deployed label — `infra-check` already reports `RESEND_API_KEY` by name. |
| A bookmark or an old tab points at `/settings` or `/settings/billing` and gets the not-found page | Accepted by the product owner: no redirect. Every link the product renders or mails is updated in the same release, through one constant. |
| A billing reminder already in someone's inbox links to the old address | Accepted (§9). The next reminder carries the new link, and the dashboard's payment card leads to the statement. |
| A payer returns from an open checkout to the old address | The payment is still recorded — confirmation never depends on the return page. Only `budo` staging binds a provider today. |
| An address is missed in the move and a link 404s | The address is one shared constant; a repository search for `settings/billing` must come back empty outside `docs/product/RFCs` and `docs/product/milestones`, and that search is a success criterion. |
| Renaming `layout.nav.settings` breaks a test or a missed reference | The i18n coverage script and the type checker both fail on a missing key. |
| An avatar object outlives its row | It cannot through the API (soft delete only); if it ever does, the storage audit reports it under the `avatars/` prefix with its owner id. |

## Success Criteria

**Phase 1**
- `GET /v1/me/profile` returns the caller's name, e-mail, phone, bio and `hasPassword`; with no
  token it is `401`. No request can read or write another user's profile — there is no id to pass.
- `PATCH /v1/me/profile` with `{ "email": "x@y.z" }` is `400` and changes nothing.
- A phone of 9 digits or 16 digits is `400`; `+55 (11) 98765-4321` is stored as `5511987654321`.
- A 281-character bio is `400`; a bio containing `<b>` is stored and rendered as those characters.
- The profile is served at `/profile` and billing at `/billing`, including with a `?checkout=` query
  after a sign-in; billing's back link returns to `/profile`. `/settings` and `/settings/billing`
  have no page and no redirect.
- A billing reminder and a new checkout's return address both point to `${WEB_BASE_URL}/billing`.
- Searching the repository for `settings/billing` finds nothing outside `docs/product/RFCs` and
  `docs/product/milestones`; `apps/web/src/app/(protected)/settings/` does not exist.
- After a page reload the nav chip shows the user's first name and initials.
- At 390 px: no horizontal scroll, every control at least 44 px tall, *Salvar alterações* full
  width, and the password dialog fully inside the viewport — checked against the two phone
  artboards. At 1280 px the page matches the desktop artboard.
- The password dialog changes a password with the same rules and messages as today, traps focus,
  closes on `Esc` and returns focus to its button.
- A Google-only account sees the explanation instead of *Alterar senha*.
- `check-i18n-coverage` passes; `dict-en.ts` and `dict-pt.ts` have identical keys.

**Phase 2**
- A 4 MB phone photo is uploaded as a square JPEG of at most 512 px and appears in the page and in
  the nav chip without a reload.
- A text file renamed `.jpg` is refused: `422 UPLOAD_MISMATCH`, no object left in the bucket, the
  previous photo still shown.
- Replacing a photo leaves exactly one object under `avatars/{userId}/`; *Remover* leaves none.
- The eleventh presign in an hour is `429`.
- The admin storage audit lists an avatar object with its owner, not as an orphan.

**Phase 3**
- A request with a wrong current password is `400` and sends no mail.
- The e-mail does not change until the link is opened; opening it signs the user out everywhere and
  mails the old address.
- Requesting an address that belongs to another account answers `202` and sends nothing.
- A used or expired link is `400` and changes nothing.

## Open Questions

1. **Who else sees the photo, the phone and the bio?** This RFC stores them for their owner only. The
   obvious next readers are staff, read-only, in the admin user detail (the school contacting a
   student), and classmates wherever an author is named (comments, shared notes, the leaderboard).
   Each widens what a student's upload is exposed to and needs its own decision. — product owner.
2. **Does the e-mail change ship in this milestone?** Recommended: yes, as Phase 3. The alternative
   is to keep the field read-only and leave the change to an admin tool that does not exist yet.
   — product owner.
3. **Is the phone a WhatsApp number?** The field is labelled *Telefone* and validated as any
   international number. If the school will use it for WhatsApp, the label should say so. — product
   owner.
4. **Block order on a phone.** Form first, then *Financeiro* and *Senha* (as designed), or the two
   account cards first. — product owner, on the phone artboard.
5. **Bio length.** 280 characters is the design's proposal, not a requirement. — product owner.

### Resolved Decisions

- **The profile lives at `/profile`** (`apps/web/src/app/(protected)/profile/page.tsx`), not at
  `/settings`. — product owner, 2026-12-19.
- **No redirect from `/settings` to `/profile`**, for bookmarks, old tabs or any other reason; the
  old page is simply removed. — product owner, 2026-12-19.
- **Billing moves to `/billing` and `/settings` is eliminated**, in this RFC, with no redirect from
  `/settings/billing`. — product owner, 2026-12-19.
- **The phone layout is part of the design.** The canvas carries the page and the password dialog at
  390 px. — product owner, 2026-12-19.
- **The canvas is the design base** for this RFC. — product owner, 2026-12-19.
- **The password change opens in a dialog.** — product owner, 2026-12-18.

## References

- Design canvas (desktop, dialog, and both at 390 px): https://claude.ai/artifact/UNrpARrpHHCBqmRHePJNG1
- Relevant code: `apps/web/src/app/(protected)/settings/page.tsx`,
  `apps/web/src/app/(protected)/settings/billing/page.tsx:326`, `apps/web/src/app/robots.ts`,
  `apps/api/src/core/billing/billing-service.ts` and `apps/api/src/core/payments/gateway-service.ts`
  (the two places that build the billing address), `apps/web/src/lib/post-login-destination.ts`,
  `apps/web/src/components/billing/standing-banner.tsx`,
  `apps/web/src/components/dashboard/PaymentDueCard.tsx`,
  `apps/web/src/components/layout/nav.tsx`, `apps/web/src/context/auth-context.tsx:42`,
  `apps/api/src/routes/me/account.ts`, `apps/api/src/controllers/account.controller.ts`,
  `apps/api/src/controllers/google-oauth.controller.ts` (`resolveUser`),
  `apps/api/src/controllers/admin-events.controller.ts` (the flyer lifecycle),
  `apps/api/src/controllers/submissions.controller.ts` (finalize and `readHead`),
  `packages/shared/domain/media/limits.ts`, `packages/shared/domain/storage/key-owners.ts`,
  `packages/shared/domain/contact/whatsapp.ts`, `apps/api/migrations/0001_create_users.sql`
- Related RFCs: RFC 0014 (events board — the flyer upload this photo mirrors), RFC 0018 (storage key
  ownership), RFC 0020 (student submissions — finalize verification and the pending sweep),
  RFC 0026 (payment gateway — the reminders and the checkout return whose address moves to `/billing`), RFC 0028 (topic page
  redesign — the precedent for a design canvas reviewed at phone and desktop widths)
