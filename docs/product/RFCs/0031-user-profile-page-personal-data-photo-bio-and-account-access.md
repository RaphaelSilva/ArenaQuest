# RFC 0031: User profile page: personal data, photo, bio and account access in one place

**Date:** 2026-12-19
**Status:** Draft
**Author:** raphaelsilva
**Affected:**
- `apps/web/src/app/(protected)/profile/page.tsx` (new — the caller's own profile at `/profile`: photo, personal data, *Sobre mim*, the *Financeiro* and *Senha* cards)
- `apps/web/src/app/(protected)/profile/[userId]/page.tsx` (new — `/profile/{userId}`: the editable page when the id is the caller's, the **read-only** view of that person otherwise)
- `apps/web/src/app/(protected)/settings/page.tsx` (removed — its password form moves into the dialog and nothing replaces the page)
- `apps/web/src/app/(protected)/billing/page.tsx`, `use-checkout-return.ts`, `__tests__/` (moved, unchanged, from `settings/billing/` — billing is served at `/billing`; its back link returns to `/profile`). The `settings/` folder is deleted: `/settings` and `/settings/billing` no longer resolve, with no redirect
- `packages/shared/domain/billing/web-path.ts` (new — `WEB_BILLING_PATH = '/billing'`, the one place the address is written)
- `apps/api/src/core/billing/billing-service.ts` (the reminder e-mails' pay link), `apps/api/src/core/payments/gateway-service.ts` (the checkout return address) — both build `${WEB_BASE_URL}` + `WEB_BILLING_PATH`
- `apps/web/src/components/billing/standing-banner.tsx`, `apps/web/src/components/dashboard/PaymentDueCard.tsx` (link to `/billing`); `apps/web/src/lib/post-login-destination.ts` (comment only — the rule is path-agnostic)
- `apps/web/src/app/robots.ts` (`/settings` leaves the disallowed paths; `/profile` and `/billing` join them)
- `apps/api/test/**` and `apps/web/src/**/__tests__/**` that assert the billing address, including the three recorded `apps/api/test/fixtures/mercadopago/preference-*.json`
- `CLAUDE.md`, `docs/operations/payments.md`, `docs/product/FEATURES.md` (the billing address they quote)
- `apps/web/src/components/profile/ProfileForm.tsx`, `AvatarField.tsx`, `AccountCards.tsx`, `ChangePasswordDialog.tsx` (new — the page's four blocks; the dialog carries today's password form unchanged), `ProfileReadView.tsx` (new — the read-only view)
- `apps/web/src/components/layout/nav.tsx` (the *Configurações* link becomes a profile chip — photo or initials plus first name — on desktop and in the phone top bar; the drawer entry is renamed *Perfil*)
- `apps/web/src/context/profile-context.tsx` (new — the caller's profile, loaded once per session and shared by the nav chip and the page)
- `apps/web/src/lib/profile-api.ts` (new — `getProfile`, `getUserProfile`, `updateProfile`, avatar `presign` / `finalize` / `remove`, e-mail change); `apps/web/src/lib/api-types.gen.ts` (regenerated)
- `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts` (new `profile.*` keys, `layout.nav.settings` → `layout.nav.profile`; identical keys)
- `apps/api/migrations/0035_create_user_profiles.sql` (new — `user_profiles`: phone and its two app flags, bio, avatar columns)
- `apps/api/migrations/0036_create_email_change_requests.sql` (new — Phase 3 only)
- `packages/shared/types/entities.ts` (`Entities.Identity.Profile` redefined to match the table; it has no consumer today)
- `packages/shared/ports/i-user-profile-repository.ts` (new), `i-email-change-repository.ts` (new, Phase 3), `i-storage-reference-repository.ts` (an `avatar` reference kind)
- `packages/shared/domain/profile/limits.ts` (new — name and bio bounds, the avatar ceiling read from the media table), `packages/shared/domain/profile/bio.ts` (new — `sanitizeProfileBio`), `packages/shared/domain/contact/phone.ts` (new — `normalizePhone`)
- `packages/shared/domain/storage/key-owners.ts` (registers `user_profiles.avatar_key` and `avatar_pending_key`; parses the `avatars/` prefix)
- `apps/api/src/adapters/db/d1-user-profile-repository.ts` (new), `d1-storage-reference-repository.ts` (resolves avatar keys), `d1-email-change-repository.ts` (new, Phase 3)
- `apps/api/src/controllers/profile.controller.ts` (new), `apps/api/src/routes/me/profile.ts` (new), `apps/api/src/routes/me/index.ts`, `apps/api/src/container.ts` (wiring, the `rl:avatar:` and `rl:email-change:` limiters)
- `apps/api/src/routes/public/profiles.ts` (new — `GET /v1/users/{id}/profile`, the read-only view of another user), `apps/api/src/routes/public/index.ts`
- `apps/api/src/routes/auth/email-change.ts` (new, Phase 3 — the anonymous confirmation route)
- `apps/api/src/jobs/sweep-pending-avatars.ts` (new — abandoned avatar uploads, in the daily run)
- `apps/api/src/openapi/components/entities.ts` (the `Profile` and `UserProfileView` schemas)

---

## Summary

Replace the *Configurações* page — today a link to billing and a password form — with a **profile
page for the logged-in user, at its own address `/profile`**: a photo, the personal data (name,
phone — marked as WhatsApp, Telegram or both — and e-mail), a *Sobre mim* text of up to 500
characters that accepts Markdown, a card that opens *Financeiro* and a card that opens the password
change **in a dialog**. The same address with a user id, `/profile/{userId}`, shows **another
person's profile read-only**: name, photo and *Sobre mim* to any logged-in user, phone and e-mail to
staff only. `/settings` disappears altogether: billing, its only other tenant, moves to `/billing`.
The page is one design at every width: two columns on a desktop, one column on a phone, with the
same blocks in the same order. Behind it, the API gains what it does not have at all today — a
profile the caller can read and write (`GET` / `PATCH /v1/me/profile`), a filtered read of someone
else's (`GET /v1/users/{id}/profile`), a photo upload on the existing `presign → PUT → finalize`
lifecycle, and a confirmed e-mail change. The most important consequence: a user can correct their
own name, phone, photo and e-mail without asking an admin, the web finally knows the user's name
after a page reload, and the product has the page that comments and the ranking will later link a
person's name to.

## Motivation

A user of ArenaQuest has an account but no profile. Everything personal is fixed at registration or
editable only by an admin, and two of the fields the product owner asked for do not exist anywhere.

| Case | Today | Covered by this RFC? |
|---|---|---|
| A student's name was typed wrong at registration | Only an admin can change it (`PATCH /v1/admin/users/{id}`) | Yes — `PATCH /v1/me/profile` |
| The school needs a phone number for a student | No column, no field | Yes — `phone` |
| A student wants a photo instead of nothing | No avatar anywhere in the product | Yes — avatar upload |
| A student wants to say who they are | No field | Yes — `bio` (*Sobre mim*), 500 characters, Markdown |
| The school wants to know whether a number answers on WhatsApp or Telegram | Nothing to record it | Yes — two marks stored with the phone |
| A classmate, or staff, wants to see who a person is | No page shows a user to anyone but an admin | Yes — `/profile/{userId}`, read-only, contact data for staff only |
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
- The same page at **`/profile/{userId}`**: editable when the id is the caller's own, **read-only**
  otherwise. Read-only shows name, photo and *Sobre mim* to any logged-in user; phone, its app marks
  and e-mail only to `admin` and `content_creator`; *Financeiro* and *Senha* never.
- **No `/settings` left.** The old page is removed and billing moves from `/settings/billing` to
  `/billing` (§9), with **no redirect** from either old address: every link the product renders or
  mails is updated, and an old bookmark is not worth a compatibility route.
- The page works at 390 px exactly as designed: one column, 44 px touch targets, a full-width save
  button, the password dialog inside the viewport.
- The caller **writes only their own** profile: no write route takes a user id. The one route that
  does take an id is a read, and what it returns is decided on the server by who is asking.
- The photo follows the upload lifecycle the product already trusts — presigned PUT, verified on
  finalize against the shared media limits — under its own key prefix.
- An e-mail change is never applied on the user's word alone: it takes the current password and a
  link sent to the new address.
- The password change keeps its endpoint, rules and messages; only its container changes.

**Non-Goals**
- **Linking to a profile from anywhere else** — an author's name in comments and shared notes, a row
  of the ranking, the admin user list — and showing the photo in those places. The read-only page
  exists and is reached by its address; what leads to it is a later RFC (owner decision,
  2026-12-20: this one is the profile page only).
- Moderating another person's photo or *Sobre mim*, and any admin area for it — not a problem to
  solve now, and not this RFC's focus (owner decision, 2026-12-20).
- Images, headings sized as page titles and raw HTML in *Sobre mim* (§4).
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
| [Perfil · Leitura (colega)](https://claude.ai/artifact/UNrpARrpHHCBqmRHePJNG1#artboard-Leitura) | Another person's profile as a student or tutor sees it, at 1280 px |
| [Perfil · Leitura (equipe)](https://claude.ai/artifact/UNrpARrpHHCBqmRHePJNG1#artboard-LeituraEquipe) | The same profile as staff see it: the *Contato* block is added |
| [Perfil · Leitura · Celular (equipe)](https://claude.ai/artifact/UNrpARrpHHCBqmRHePJNG1#artboard-LeituraMobile) | The staff read-only view at 390 px |

The phone artboards render the desktop artboards' own markup at 390 px — there is one layout, not
two — which is the property the implementation must keep.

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
│ │        Este número tem ☑ WhatsApp ☐ Telegram  └─────────────────────────────┘  │
│ │ [E-mail                                ] │                                   │
│ ├──────────────────────────────────────────┤                                   │
│ │ Sobre mim                                │                                   │
│ │ [textarea, Markdown          ]   99 / 500│                                   │
│ ├──────────────────────────────────────────┤                                   │
│ │                    [Salvar alterações]   │                                   │
│ └──────────────────────────────────────────┘                                   │
└───────────────────────────────────────────────────────────────────────────────┘
```

- **One form, one save.** Name, phone, its two marks and *Sobre mim* are saved together by
  *Salvar alterações*.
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
- **Under *Telefone*, two checkboxes** — *WhatsApp* and *Telegram*, in a group read as *Este número
  tem* — say where the number answers: one, both or neither. They are disabled while the field is
  empty, and clearing the number unticks both. Each is a real checkbox with its label, 44 px tall.
- ***Sobre mim* opens rendered.** The owner lands on their text as other people read it — the
  Markdown rendered by the same `MarkdownViewer` the read-only view uses — with an *Editar texto*
  button under it (owner decision, 2026-12-20). The button swaps the block for a textarea holding
  the Markdown source, with a live `n / 500` counter and a *Pré-visualizar* button that swaps back;
  neither swap saves or discards anything, and *Salvar alterações* works from either state. An empty
  *Sobre mim* opens in the textarea, since there is nothing to preview. Above the block, in both
  states: *Outras pessoas da plataforma podem ler. Aceita Markdown: negrito, itálico e listas.*
- **The page says who reads what.** Under *Dados pessoais*: *Seu nome aparece para todos. Telefone e
  e-mail, só para você e para a equipe.* The *Sobre mim* hint says other people can read it (§10).
- **Single `<h1>`** (*Perfil*); the card titles are `<h2>`. Every input has a visible `<label>`.

### 2. Phone, tablet and desktop

The page is fluid. There are no separate phone components and no user-agent checks.

| Width | Layout |
|---|---|
| ≥ ~930 px (the form's 560 px minimum + gap + the 300 px side column fit) | Two columns: the form card grows, the account cards keep ~300 px. Container `max-width: 1080px`. |
| below that | One column, in source order: form card, *Financeiro*, *Senha* — the form first, as the owner decided (2026-12-20). The side column wraps under the form by `flex-wrap`, with no breakpoint of its own. |
| < 768 px (`md`, the bar's existing breakpoint) | The link row is replaced by the hamburger, as today. The top bar is hamburger · logo · profile chip. |
| ≤ 560 px | Card padding 28 → 20 px and page gutter 24 → 16 px; *Nome* and *Telefone* stack (the grid is `repeat(auto-fit, minmax(min(240px, 100%), 1fr))`), the two marks staying on one row under *Telefone*; *Trocar foto* / *Remover* take a full row and share it; *Salvar alterações* is full width. |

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
  phone_whatsapp      INTEGER NOT NULL DEFAULT 0 CHECK (phone_whatsapp IN (0, 1)),
  phone_telegram      INTEGER NOT NULL DEFAULT 0 CHECK (phone_telegram IN (0, 1)),
  bio                 TEXT NOT NULL DEFAULT '',  -- Markdown source, sanitised, at most 500 characters
  avatar_key          TEXT,                      -- the live photo, or NULL
  avatar_type         TEXT,
  avatar_size_bytes   INTEGER,
  avatar_pending_key  TEXT,                      -- an upload presigned but not finalized
  avatar_pending_type TEXT,
  avatar_pending_at   TEXT,
  updated_at          TEXT NOT NULL DEFAULT (datetime('now'))
);
```

- A user with no row has `phone: null`, both marks `false`, `bio: ''` and no photo; reads
  `LEFT JOIN` and never insert.
- `name` and `email` stay on `users`. The profile write updates `users.name` through the existing
  `IUserRepository.update`, which already refuses the `system` user.
- **Phone** is stored as digits. `normalizePhone` (`packages/shared/domain/contact/phone.ts`) shares
  `normalizeWhatsapp`'s rule — strip non-digits, accept 10 to 15 — so the web validates with the
  function the API enforces. The page shows it formatted; the API returns digits.
- **Phone marks.** `phone_whatsapp` and `phone_telegram` say where the number answers (owner
  decision, 2026-12-20: *WhatsApp ou Telegram*, either, both or neither). They mean nothing without
  a number: a write that leaves `phone` empty stores both as `0` in the same statement, and a write
  that asks for a mark with no number is refused (§5).
- **Bio is Markdown** (owner decision, 2026-12-20), stored as its source. On write it goes through
  `sanitizeProfileBio` (`packages/shared/domain/profile/bio.ts`): the shared `sanitizeMarkdown`
  that notes and topic content already use, then trimmed, and two things the shared sanitiser lets
  through are removed — **image syntax** (`![alt](url)` becomes its alt text) and **raw HTML tags**.
  A bio is read by other people (§10), and an image in it would make every viewer's browser call a
  host the author chose. The 500-character limit is counted on the stored source, after
  sanitising. It is rendered through the existing `MarkdownViewer` (`renderMarkdown`), with headings
  styled as bold body text so a `#` line cannot outrank the page's own title.
- `Entities.Identity.Profile` becomes `{ userId, phone, phoneWhatsapp, phoneTelegram, bio,
  avatar: { key, type, sizeBytes } | null, updatedAt }`, and `IUserProfileRepository` exposes `get`, `getPublic`, `getContact`, `upsert`, `setPendingAvatar`,
  `promotePendingAvatar`, `clearAvatar` and `listStalePending`.
- `packages/shared/domain/profile/limits.ts` holds `PROFILE_NAME_MIN = 2`, `PROFILE_NAME_MAX = 80`,
  `PROFILE_BIO_MAX = 500`, and `AVATAR_MAX_BYTES`, **read from** `MEDIA_SIZE_LIMIT_BYTES` — the media
  table stays the single source of truth for a byte ceiling.

### 5. HTTP surface

The caller's own profile lives under `/v1/me`, behind the sub-app's `authGuard`, for any role; the
subject is always the token's `sub`. One more route, outside `/v1/me`, reads another user's profile
(§10). Every response carries `Cache-Control: private, no-store`.

```
GET    /v1/me/profile                    → 200 Profile
PATCH  /v1/me/profile                    → 200 Profile          { name?, phone?, phoneWhatsapp?, phoneTelegram?, bio? }   (strict)
POST   /v1/me/profile/avatar/presign     → 200 { uploadUrl, expiresAt }
POST   /v1/me/profile/avatar/finalize    → 200 Profile
DELETE /v1/me/profile/avatar             → 200 Profile          (idempotent)
POST   /v1/me/change-password            unchanged
GET    /v1/users/{id}/profile            → 200 UserProfileView  (§10)
```

```ts
interface Profile {
  id: string;
  name: string;
  email: string;
  phone: string | null;        // digits
  phoneWhatsapp: boolean;
  phoneTelegram: boolean;
  bio: string;                 // Markdown source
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
| `phoneWhatsapp`, `phoneTelegram` | booleans. `true` needs a number — the one in the same body, or the stored one when `phone` is absent | `400`, `meta.field` names the mark |
| `bio` | `sanitizeProfileBio`, then at most 500 characters | `400`, `meta.field = 'bio'` |

A body that clears `phone` stores both marks as `false` whatever else it carries, in the same
statement. Only the fields present are written; an empty body is a `400`. Validation uses `@ValidateBody` and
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

The flow below was confirmed by the product owner (2026-12-20): the current password, a
confirmation link sent to the new address, and `users.email` rewritten only when that link is
opened. It ships in this milestone, as its third phase. Until Phase 3 ships, the *E-mail* field is read-only with its helper line (*É com este e-mail que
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

### 10. Read-only view: `/profile/{userId}`

The profile is also the page that will identify a person elsewhere in the product — the author of a
comment, a row of the ranking. Those links are not built here (*Non-Goals*); the page they will lead
to is, so it can be reviewed and tested by typing an id into the address.

```
/profile             → the caller's own profile, editable
/profile/{userId}    → userId is the caller's  → the same editable page
                       anyone else's           → read-only
```

**What read-only shows** (owner decision, 2026-12-20):

| Viewer | Name, photo, *Sobre mim* | Phone, its marks, e-mail | *Financeiro*, *Senha*, any edit control |
|---|---|---|---|
| The owner | editable page (§1) | editable page | yes |
| `admin`, `content_creator` | yes | yes — the *Contato* block, tagged *Visível só para a equipe* | never |
| `tutor`, `student` | yes | **no** | never |

- **Layout.** One card, `max-width: 760px`: the photo (112 px) beside the person's name, which is
  the page's `<h1>` under the eyebrow *Perfil*; *Sobre mim* rendered from its Markdown; for staff, a
  *Contato* block with e-mail and phone as a `<dl>`, and a pill per mark (*WhatsApp*, *Telegram*)
  beside the number. An empty *Sobre mim* shows *Ainda não escreveu sobre si.*; a missing phone
  shows *Não informado*. The nav chip keeps showing the **viewer**, not the person viewed. At
  390 px the card takes the full width and the *Contato* pairs stack.
- **Route.** `profile/[userId]/page.tsx`, a client page on the edge runtime like the other dynamic
  pages under `(protected)`. It compares the id with the session's and renders either the editor or
  `ProfileReadView`; the comparison only picks a component — what data arrives is decided by the
  API.

```
GET /v1/users/{id}/profile   → 200 UserProfileView
```

```ts
interface UserProfileView {
  id: string;
  name: string;
  bio: string;                 // Markdown source, already sanitised
  avatarUrl: string | null;    // presigned GET, 1 h
  contact: {                   // null unless the caller is the owner, an admin or a content creator
    email: string;
    phone: string | null;
    phoneWhatsapp: boolean;
    phoneTelegram: boolean;
  } | null;
}
```

- Mounted in `routes/public/` — the directory for authenticated, non-admin routes — behind
  `authGuard`, for any role. With no token it is `401`.
- **`contact` is a second statement, not a filtered field.** `getPublic(id)` selects name, bio and
  the avatar columns and nothing else; `getContact(id)` selects e-mail, phone and the marks and is
  **called only** when the caller is the owner or holds `admin` or `content_creator`. A student's
  request never runs the statement that reads a phone number, so no mapping mistake can leak one.
  `tutor` sees what a student sees, as with notes.
- **`404` on any miss** — an unknown id, or a user whose status is not `active` (inactive, pending,
  banned, and the `system` actor) — with the same body, so the route says nothing about which ids
  exist. It never answers `403`.
- `hasPassword`, `pendingEmail`, roles, status and timestamps are not part of the view, for any
  caller.
- No rate limit of its own: ids are UUIDs, and the route needs a session.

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
   not access control. Revisit when a later RFC puts photos on a high-volume listing (comments,
   the ranking), where one signed URL per row becomes the cost.
5. **Serving the photo through an API route (`GET /v1/me/avatar`).** Rejected: the web authenticates
   with a bearer token held in memory, which an `<img src>` cannot send.
6. **Resizing in the Worker.** Rejected: no image codec is available without a new dependency or a
   paid image service; the browser already has one. The API still enforces type, size and signature
   on what arrives.
7. **Applying an e-mail change immediately, behind the current password only.** Simpler, no mail.
   Rejected: a mistyped address becomes the only way into the account, with no way back.
8. **Bio as plain text, 280 characters.** The first draft: no sanitising step and no rendering
   surface. Rejected by the product owner (2026-12-20): 500 characters and Markdown, as notes and
   topic content already accept. What plain text gave for free — no remote image, no markup — is
   kept by `sanitizeProfileBio` (§4).
9. **Leaving billing at `/settings/billing`.** The second draft did: the address is built in the
   API and already sits in delivered e-mails. Rejected by the product owner (2026-12-19): it keeps
   a `settings/` folder alive for a single page that is not a setting.
10. **Billing under the profile, `/profile/billing`.** Rejected: billing is opened from the
    dashboard, from the standing banner, from e-mails and from the payment return, not only from
    the profile; `/billing` is its own area and mirrors `/admin/billing`.
11. **A redirect from the old addresses.** It would keep delivered e-mails and bookmarks working.
    Rejected by the product owner (2026-12-19): no compatibility routes; the cost is in §9.
12. **A separate address for the read-only view (`/users/{id}`, `/people/{id}`).** Rejected: the
    owner asked for `profile/<user_id>`, turning read-only when the id is not the caller's. One
    address per person, whoever looks at it.
13. **Showing phone and e-mail to every logged-in user.** Rejected by the product owner
    (2026-12-20): contact data is for the school's staff. A classmate sees who the person is, not
    how to reach them outside the platform.
14. **One statement returning the whole profile, with contact removed in the controller.** Rejected:
    it puts a phone number in memory on every student request and makes privacy depend on a mapping
    line. Two statements, the second never run for a non-staff caller, is the pattern the anonymous
    events listing already follows.
15. **Phone app as a single choice (WhatsApp *or* Telegram), or as a second phone field.** Rejected
    by the product owner (2026-12-20): two independent marks on the one number — a number can answer
    on both, or on neither.
16. **A separate phone layout.** Rejected: the canvas shows the single fluid layout holding at
   390 px; two layouts would have to be kept in step forever.

## Implementation Plan

About **11 dev days** in three phases, each shippable on its own. The milestone and its task files
are written after this RFC is approved (`write-feature`, `write-tasks`).

### Phase 1 — Profile data, the two views and the addresses (~6.5 days, API then web)

Migration 0035, the port and its D1 adapter, `GET` / `PATCH /v1/me/profile` (`avatarUrl` and
`pendingEmail` always `null`), the phone marks, `sanitizeProfileBio`, the shared limits and
`normalizePhone`, and `GET /v1/users/{id}/profile` with its two statements. On the web: the new
`/profile` route with the page layout at every width, `ProfileForm` (with the two checkboxes and the
Markdown bio that opens rendered), `AccountCards`, `ChangePasswordDialog` (moving the existing form), `ProfileContext`,
the nav chip with initials, `/profile/[userId]` with `ProfileReadView` in its student and staff
forms, the dictionary keys. The photo row shows initials with
no buttons; *E-mail* is read-only. In the same release, §9: `WEB_BILLING_PATH`, the billing folder
moved to `/billing`, the two API builders, the web links, `robots.ts`, the specs and fixtures that
assert the address, the three documents that quote it, and the `settings/` folder deleted.

### Phase 2 — Photo (~2.5 days, API then web)

Presign / finalize / delete, the `rl:avatar:` limiter, the storage registry and reference kind, the
daily sweep. On the web: `AvatarField` with the client-side crop and resize, upload progress and
errors, the photo in the nav chip and in the read-only view, the expiry refresh.

### Phase 3 — E-mail change (~2 days, API then web)

Migration 0036, the request / cancel / confirm routes, the two mails, the `rl:email-change:`
limiter. On the web: the editable field with its password prompt, the pending state, the
`/auth/confirm-email` page. It is part of the milestone (owner decision, 2026-12-20) and is the
last phase because nothing in Phases 1–2 depends on it.

## Tradeoffs & Risks

| Risk | Mitigation |
|---|---|
| The product starts holding a phone number and a face — personal data it did not hold before | Both are optional, removable by the owner at any time (*Remover*, clearing the field), never logged, and the photo is served only through short-lived signed URLs. The phone and the e-mail are read by the owner and by staff only (§10). Backups already cover D1; the manual media mirror already covers the bucket. |
| Any logged-in user can open anyone's name, photo and *Sobre mim* by id | That is the decision (§10), and it is what comments and the ranking will need. Ids are UUIDs, nothing links to a profile yet, and the view carries no contact data, role or status. The page tells the owner who reads what, under *Dados pessoais* and beside *Sobre mim* (§1). |
| A student writes something unacceptable in *Sobre mim*, or uploads an unacceptable photo, and staff cannot remove it | Not solved here: no route lets staff edit another person's profile. Accepted by the product owner (2026-12-20): moderation and its admin area are out of this RFC. The existing lever is deactivating the account, which turns the profile into a `404`; the RFC that links profiles from comments and the ranking is where it is taken up again. |
| A bio's Markdown carries a remote image or a hostile link | Images and raw HTML are removed on write (`sanitizeProfileBio`); `javascript:` and `data:` links are already stripped by the shared sanitiser, on write and again on render. Ordinary links stay; the read-only view renders them with `target="_blank"` and `rel="noopener noreferrer nofollow"`, which is a success criterion. |
| A phone number leaks to a student through the read-only route | It is never selected for that caller: contact is a separate statement run only for the owner and staff, and a test asserts the statement is not executed on a student request. |
| A mark says *WhatsApp* for a number that is not on WhatsApp | It is the owner's declaration and is shown as one; the product never messages the number. |
| On a phone, *Financeiro* and *Senha* sit below a long form | Decided: the form comes first (owner, 2026-12-20). The form is the page's purpose and is ~1 000 px tall at 390 px; billing is also reached from every reminder e-mail and from the dashboard's payment card. |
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
- `GET /v1/me/profile` returns the caller's name, e-mail, phone, its two marks, bio and
  `hasPassword`; with no token it is `401`. No request can **write** another user's profile — no
  write route takes an id.
- `PATCH /v1/me/profile` with `{ "email": "x@y.z" }` is `400` and changes nothing.
- A phone of 9 digits or 16 digits is `400`; `+55 (11) 98765-4321` is stored as `5511987654321`.
- `{ "phoneWhatsapp": true }` on a profile with no phone is `400`; clearing `phone` stores both
  marks as `false`; a number can carry both marks, one or none.
- A 501-character bio is `400` and a 500-character one is stored. `**terças**` renders bold in the
  read-only view; `![x](https://example.com/p.png)` is stored as `x`; `<img src=…>`, `<script>` and
  a `javascript:` link leave no element and no request behind; an ordinary link opens in a new tab
  with `rel="noopener noreferrer nofollow"`.
- The owner's *Sobre mim* opens rendered, with *Editar texto*; the textarea and *Pré-visualizar*
  swap without losing an unsaved edit; an empty one opens in the textarea.
- `/profile/{ownId}` is the editable page. `/profile/{otherId}` is read-only: no input, no
  *Salvar*, no *Financeiro*, no *Senha*, no *Trocar foto*.
- `GET /v1/users/{id}/profile` as a student or a tutor returns `contact: null`, and the statement
  that reads e-mail and phone is not executed; as an admin or a content creator it returns the
  e-mail, the phone and both marks. An unknown id and an inactive, pending, banned or `system` user
  are the same `404`. With no token it is `401`.
- The staff read-only view shows the *Contato* block tagged *Visível só para a equipe*; a student's
  view of the same person has no such block.
- The profile is served at `/profile` and billing at `/billing`, including with a `?checkout=` query
  after a sign-in; billing's back link returns to `/profile`. `/settings` and `/settings/billing`
  have no page and no redirect.
- A billing reminder and a new checkout's return address both point to `${WEB_BASE_URL}/billing`.
- Searching the repository for `settings/billing` finds nothing outside `docs/product/RFCs` and
  `docs/product/milestones`; `apps/web/src/app/(protected)/settings/` does not exist.
- After a page reload the nav chip shows the user's first name and initials.
- At 390 px: no horizontal scroll, every control at least 44 px tall, *Salvar alterações* full
  width, the two marks on one row under *Telefone*, and the password dialog fully inside the
  viewport — checked against the phone artboards. At 1280 px the page and the two read-only views
  match their desktop artboards.
- The password dialog changes a password with the same rules and messages as today, traps focus,
  closes on `Esc` and returns focus to its button.
- A Google-only account sees the explanation instead of *Alterar senha*.
- `check-i18n-coverage` passes; `dict-en.ts` and `dict-pt.ts` have identical keys.

**Phase 2**
- A 4 MB phone photo is uploaded as a square JPEG of at most 512 px and appears in the page and in
  the nav chip without a reload, and in that person's read-only view for another user.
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

None. Every question raised by this RFC was answered by the product owner and is recorded below.

### Resolved Decisions

- **No moderation of another person's profile in this RFC**, so that no admin area has to be built
  for it. — product owner, 2026-12-20.
- **The owner's *Sobre mim* always opens as rendered Markdown**; editing the source is one button
  away. — product owner, 2026-12-20.
- **Another person's profile is read-only at `/profile/{userId}`.** The profile will later identify
  a user in comments and in the ranking, and a colleague opening it lands on that address in
  read-only mode; with the caller's own id it is the editable page. This RFC builds the page only —
  nothing links to it yet. — product owner, 2026-12-20.
- **Read-only shows name, photo and *Sobre mim* to any logged-in user**; phone and e-mail only to the
  owner and to staff (`admin`, `content_creator`); *Financeiro* and *Senha* never. — product owner,
  2026-12-20.
- **The phone carries two marks, WhatsApp and Telegram** — one, both or neither — stored with the
  number. — product owner, 2026-12-20.
- **E-mail change: current password, then a confirmation link to the new address; the `users` row is
  rewritten only after the link is opened.** A Google-only account cannot change its e-mail. It
  ships in this milestone. — product owner, 2026-12-20.
- ***Sobre mim* is 500 characters and accepts Markdown.** — product owner, 2026-12-20.
- **On a phone the form comes first**, then *Financeiro* and *Senha*. — product owner, 2026-12-20.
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

- Design canvas (the page, the dialog and the read-only views, at 1280 px and at 390 px): https://claude.ai/artifact/UNrpARrpHHCBqmRHePJNG1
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
  `packages/shared/domain/contact/whatsapp.ts`, `packages/shared/utils/sanitize-markdown.ts`,
  `apps/web/src/components/catalog/MarkdownViewer.tsx`, `apps/api/src/routes/public/index.ts`,
  `apps/api/src/adapters/db/d1-user-repository.ts` (the `system` user filter),
  `apps/api/migrations/0001_create_users.sql`
- Related RFCs: RFC 0014 (events board — the flyer upload this photo mirrors, and the separate-statement
  rule for a narrower audience), RFC 0016 (student notes — Markdown sanitised on write, staff read-only), RFC 0018 (storage key
  ownership), RFC 0020 (student submissions — finalize verification and the pending sweep),
  RFC 0026 (payment gateway — the reminders and the checkout return whose address moves to `/billing`), RFC 0028 (topic page
  redesign — the precedent for a design canvas reviewed at phone and desktop widths)
