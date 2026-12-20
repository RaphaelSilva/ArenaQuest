# Milestone 35 — User profile page

**Status:** 📝 Draft
**Scope:** `apps/web` (the `/profile` and `/profile/{userId}` pages, the password dialog, the nav chip, billing moved to `/billing`), `apps/api` (profile read/write, read-only view, avatar upload, e-mail change, the billing address builders), `packages/shared` (profile limits, bio sanitiser, phone normaliser, storage key registry, the billing path constant), two D1 migrations. Derived from [RFC 0031](../../RFCs/0031-user-profile-page-personal-data-photo-bio-and-account-access.md).

> **Hard scope guardrail — read before opening any task.** This milestone may
> touch only: `apps/web/src/app/(protected)/profile/**` (new),
> `apps/web/src/app/(protected)/billing/**` (moved from `settings/billing/`, only
> its back link edited), `apps/web/src/app/(protected)/settings/**` (deleted),
> `apps/web/src/app/(auth)/**` for the `/auth/confirm-email` page,
> `apps/web/src/components/profile/**` (new), `components/layout/nav.tsx`,
> `components/billing/standing-banner.tsx`, `components/dashboard/PaymentDueCard.tsx`,
> `context/profile-context.tsx` (new), `app/(protected)/layout.tsx` (mounting it), `lib/profile-api.ts` (new),
> `lib/post-login-destination.ts` (comment), `lib/api-types.gen.ts`, `app/robots.ts`,
> both i18n dictionaries; `apps/api/migrations/0035_*` and `0036_*`,
> `apps/api/src/controllers/profile.controller.ts`, `routes/me/profile.ts`,
> `routes/me/index.ts`, `routes/public/profiles.ts`, `routes/public/index.ts`,
> `routes/auth/email-change.ts`, `routes/auth/index.ts`, the e-mail-change mail
> templates, `adapters/db/d1-user-profile-repository.ts`,
> `d1-email-change-repository.ts`, `d1-storage-reference-repository.ts`,
> `jobs/sweep-pending-avatars.ts` and its single call in `src/index.ts`, `container.ts`,
> `openapi/components/entities.ts`, the one line each in
> `core/billing/billing-service.ts` and `core/payments/gateway-service.ts` that
> builds the billing address; `packages/shared/domain/profile/**`,
> `domain/contact/phone.ts`, `domain/billing/web-path.ts`,
> `domain/storage/key-owners.ts`, `types/entities.ts` (`Identity.Profile` only),
> the profile, e-mail-change and storage-reference ports; the tests and fixtures
> that assert those files; `CLAUDE.md`, `docs/operations/payments.md` and
> `docs/product/FEATURES.md` for the billing address they quote. It is **not** an
> opportunity to: link to a profile from comments, notes, the ranking or the admin
> user list, or show photos there; moderate another person's photo or *Sobre mim*
> or build any admin area for it; let anyone edit another user's profile or change
> admin user management; set a first password on a Google-only account; add time
> zone, language or notification preferences; process images on the server; change
> the billing page's content, its checkout flow or any `/v1/me/billing` route; add
> a redirect from `/settings` or `/settings/billing`; delete or export an account;
> add an unsaved-changes guard; allow images or raw HTML in *Sobre mim*; change
> `AccountController.changePassword` or the auth context. If a refactor
> opportunity is spotted outside this scope, file a separate task — do not bundle
> it.

---

## 1. Objectives

- **A profile the caller can read and write.** `GET` / `PATCH /v1/me/profile` over a new `user_profiles` table: name, phone with its WhatsApp and Telegram marks, and a 500-character Markdown *Sobre mim*. A user stops needing an admin to fix their own name.
- **The profile page at `/profile`.** One fluid layout — two columns on a desktop, one on a phone — holding the photo, the personal data, *Sobre mim* (opening rendered, with *Editar texto*), the *Financeiro* card and the *Senha* card.
- **The password change in a dialog.** Today's form, rules, messages and endpoint, moved into `ChangePasswordDialog`; a Google-only account sees an explanation instead of a dead form.
- **A read-only view at `/profile/{userId}`.** Name, photo and *Sobre mim* for any logged-in user; phone, marks and e-mail for `admin` and `content_creator` only, read by a statement that never runs for anyone else. The page comments and the ranking will later link to.
- **The user identified in the navigation.** A profile chip (photo or initials, first name) replaces the *Configurações* link, fed by a `ProfileContext` loaded once per session — which also gives the web the user's name after a reload.
- **No `/settings` left.** Billing moves to `/billing`, every link and mailed address reads one shared constant, and the `settings/` folder is deleted, with no redirect.
- **A profile photo.** Cropped and resized in the browser, uploaded through `presign → PUT → finalize` under `avatars/`, verified on finalize, registered in the storage key registry, with abandoned uploads swept daily.
- **A confirmed e-mail change.** Current password, a link mailed to the new address, and `users.email` rewritten only when the link is opened; every session is then revoked and the old address is told.

Out of scope (explicit, from RFC 0031 Non-Goals):
- **Links to a profile from comments, notes, the ranking or the admin user list, and photos in those places** — a later RFC; this milestone builds the page they will lead to, reachable by its address.
- **Moderation of another person's photo or *Sobre mim*, and any admin area for it** — not solved now (owner decision); taken up again with the RFC that links profiles.
- **Editing another user's profile** — admin user management is untouched.
- **A first password for a Google-only account** — *Esqueci minha senha* already covers it; the profile only points there.
- **Time zone, language, notification preferences** — `users.timezone` stays where it is.
- **Server-side image processing** — the browser resizes; the Worker verifies and stores.
- **Changes to the billing page itself** — it moves and its back link changes, nothing else.
- **Redirects from the old addresses** — rejected by the product owner; the cost is in RFC §9.
- **Account deletion or data export; an unsaved-changes guard** — not part of this feature.
- **Images, page-sized headings and raw HTML in *Sobre mim*** — removed or neutralised by `sanitizeProfileBio`.

---

## 2. Functional Requirements

**Own profile (API)**
- `GET /v1/me/profile` returns `id`, `name`, `email`, `phone` (digits or `null`), `phoneWhatsapp`, `phoneTelegram`, `bio`, `avatarUrl`, `hasPassword`, `pendingEmail`, for any role, with `Cache-Control: private, no-store`.
- `PATCH /v1/me/profile` accepts a strict body of `name`, `phone`, `phoneWhatsapp`, `phoneTelegram`, `bio`; an unknown key or an empty body is refused; only the fields present are written.
- A name is 2–80 characters after trimming. A phone is cleared by `null` or `''`, otherwise normalised to 10–15 digits. A mark can be `true` only with a number; clearing the number clears both marks.
- *Sobre mim* is stored as sanitised Markdown source, at most 500 characters after sanitising; image syntax becomes its alt text and raw HTML tags are removed.
- A user with no `user_profiles` row reads as empty and no read inserts one.

**Read-only view (API)**
- `GET /v1/users/{id}/profile` answers any authenticated role with `id`, `name`, `bio`, `avatarUrl` and `contact`.
- `contact` (e-mail, phone, both marks) is present for the owner, `admin` and `content_creator`, and `null` for `tutor` and `student`.
- An unknown id and a user that is not `active` answer the same `404`.

**Photo**
- The browser centre-crops to a square, scales to at most 512 px and re-encodes as JPEG before requesting an upload; an undecodable or disallowed file is refused locally.
- Presign accepts image types and sizes from the shared media table, at most 10 times an hour per user. Finalize promotes the upload only when length, type and file signature match; otherwise nothing is kept and the previous photo stays.
- Removing the photo is idempotent. Without a photo, initials are shown.
- The storage audit names the owner of an avatar object. Uploads left pending for 24 hours are removed by the daily run.

**E-mail change**
- A request needs the current password and answers `202` whether or not the address is free; a Google-only account is refused. At most 3 requests an hour per user.
- The profile reports the pending address; the user can cancel it.
- Opening the link changes the e-mail, consumes the token, revokes every refresh token and mails the old address. A used, expired or unknown link changes nothing.

**Pages**
- `/profile` shows the caller's profile, editable. `/profile/{userId}` shows the same editable page for the caller's own id and the read-only view otherwise.
- One *Salvar alterações* saves name, phone, marks and *Sobre mim*; it is disabled until something differs and while saving. The photo actions act immediately.
- The owner's *Sobre mim* opens rendered with *Editar texto*; the textarea and *Pré-visualizar* swap without saving or losing an edit; an empty one opens in the textarea.
- The page states who reads what: under *Dados pessoais* and beside *Sobre mim*.
- *Financeiro* links to `/billing`. *Senha* opens the dialog, or explains for a Google-only account.
- The dialog traps focus, closes on *Cancelar*, ×, `Esc` and success, not on the backdrop, and returns focus to its button.
- The read-only view has no input, no save, no photo action, no *Financeiro* and no *Senha*; for staff it adds a *Contato* block tagged *Visível só para a equipe*.
- At 390 px every page is one column with 44 px controls and no sideways scroll, in both themes.
- The navigation shows the profile chip on desktop and in the phone top bar; the drawer entry reads *Perfil*.

**Addresses**
- Billing is served at `/billing`, including a `?checkout=` return after sign-in; its back link goes to `/profile`.
- Reminder e-mails and new checkouts point to `${WEB_BASE_URL}/billing`.
- `/settings` and `/settings/billing` have no page and no redirect.

**Cross-cutting**
- Every new string exists in both dictionaries under `profile.*`.
- No token, password, e-mail address or phone number reaches a log line.

---

## 3. Acceptance Criteria

- [ ] `GET /v1/me/profile` without a token is `401`; with one it returns the fields listed in §2.
- [ ] `PATCH /v1/me/profile` with `{ "email": "x@y.z" }` is `400` and changes nothing; with `{}` it is `400`.
- [ ] A 9-digit and a 16-digit phone are `400`; `+55 (11) 98765-4321` is stored as `5511987654321`.
- [ ] `{ "phoneWhatsapp": true }` on a profile with no phone is `400`; a body that clears `phone` stores both marks as `0`.
- [ ] A 501-character bio is `400`; a 500-character one is stored. `![x](https://example.com/p.png)` is stored as `x`; `<img>`, `<script>` and a `javascript:` link leave no element in the rendered view; an ordinary link renders with `target="_blank"` and `rel="noopener noreferrer nofollow"`.
- [ ] `GET /v1/users/{id}/profile` as a student and as a tutor returns `contact: null`, and a test asserts the contact statement is not executed; as an admin and as a content creator it returns e-mail, phone and both marks.
- [ ] The same route answers an identical `404` for an unknown id and for an inactive, pending, banned and `system` user, and `401` without a token.
- [ ] `/profile/{ownId}` renders the editor; `/profile/{otherId}` renders no input, no *Salvar alterações*, no *Trocar foto*, no *Financeiro*, no *Senha*.
- [ ] The owner's *Sobre mim* opens rendered; switching to the textarea and back keeps an unsaved edit; an empty one opens in the textarea.
- [ ] After a page reload the nav chip shows the user's first name and initials.
- [ ] The password dialog changes a password with today's rules and messages, closes on `Esc`, does not close on a backdrop click and returns focus to *Alterar senha*.
- [ ] An account with `hasPassword: false` sees the explanation and no dialog opens.
- [ ] `/billing` serves the statement, also with `?checkout=` after a sign-in; `/settings` and `/settings/billing` answer the not-found page.
- [ ] A billing reminder and a new checkout's return address both carry `${WEB_BASE_URL}/billing`.
- [ ] `grep -r "settings/billing"` finds nothing outside `docs/product/RFCs` and `docs/product/milestones`; `apps/web/src/app/(protected)/settings/` does not exist.
- [ ] At 390 px: no horizontal scroll, every control at least 44 px tall, *Salvar alterações* full width, the two marks on one row, the dialog inside the viewport — checked against the phone artboards; at 1280 px the page and both read-only views match theirs.
- [ ] A 4 MB photo is uploaded as a square JPEG of at most 512 px and appears in the page, in the nav chip and in the read-only view without a reload.
- [ ] A text file renamed `.jpg` ends in `422 UPLOAD_MISMATCH`, leaves no object and keeps the previous photo; finalize with nothing pending is `409 AVATAR_NOT_PENDING`.
- [ ] Replacing a photo leaves exactly one object under `avatars/{userId}/`; *Remover* leaves none; the eleventh presign in an hour is `429`.
- [ ] The admin storage audit lists an avatar object with its owner; a pending upload older than 24 h is gone after the daily run.
- [ ] An e-mail change with a wrong password is `400` and sends no mail; for a taken address it is `202` and sends none; for a Google-only account it is `409 EMAIL_CHANGE_UNAVAILABLE`.
- [ ] `users.email` is unchanged until the link is opened; opening it revokes every refresh token and mails the old address; a used or expired link is `400`.
- [ ] Migrations 0035 and 0036 apply on a fresh local D1 and pass the migration lint; the *Demo seed check* job stays green.
- [ ] `check-i18n-coverage` passes and both dictionaries have identical keys.
- [ ] `make lint`, `make test-api` and `make test-web` pass.
- [ ] No diff outside the scope declared in the guardrail.

---

## 4. Specific Stack

- **Backend:** Cloudflare Workers + Hono; adapters built per request in `buildApp(env)`; `ProfileController` returns `ControllerResult<T>`; bodies validated with `@ValidateBody` / `@Body` on **strict** Zod objects. Own-profile routes under `routes/me/` behind the sub-app's `authGuard`; the read-only view under `routes/public/` (authenticated, non-admin); the e-mail confirmation under `routes/auth/` with the IP-keyed limiter of `activate` and `reset-password`. `KvRateLimiter` prefixes `rl:avatar:` (10/h) and `rl:email-change:` (3/h). Photo storage through `R2StorageAdapter` (presigned PUT, presigned GET 1 h, `readHead` for the signature). Mail through `IMailer`. The avatar sweep is a plain function in `src/jobs/`, called from the daily branch of `scheduled()` in its own `finally`; `src/index.ts` keeps exporting handlers only.
- **Database:** D1. Migration 0035 `user_profiles` (1:1 with `users`, `ON DELETE CASCADE`); migration 0036 `email_change_requests` (hashed token, one-hour life). The contact read is its own statement.
- **Shared:** `domain/profile/limits.ts` (`PROFILE_NAME_MIN`, `PROFILE_NAME_MAX`, `PROFILE_BIO_MAX = 500`, `AVATAR_MAX_BYTES` read from the media table), `domain/profile/bio.ts` (`sanitizeProfileBio`, on top of `sanitizeMarkdown`), `domain/contact/phone.ts` (`normalizePhone`), `domain/billing/web-path.ts` (`WEB_BILLING_PATH`), `domain/storage/key-owners.ts` (the `avatars/` prefix and the two key columns), `Entities.Identity.Profile`, the ports `IUserProfileRepository`, `IEmailChangeRepository` and the `avatar` / `avatar-pending` storage reference kinds.
- **Frontend:** Next.js 15 App Router on the edge runtime, React 19, the app's inline-style conventions and `--aq-*` tokens (no new styling system); `MarkdownViewer` for *Sobre mim*; canvas APIs for the crop and resize; `ProfileContext` mounted in `(protected)/layout.tsx`; `useDict()` for every string; `api-types.gen.ts` regenerated from the OpenAPI document.
- **Design reference:** the canvas linked from RFC 0031 — the page, the dialog and the read-only views at 1280 px and at 390 px.
- **Tests:** Vitest + `@cloudflare/vitest-pool-workers` (API, including the unexecuted-statement assertion); Vitest + React Testing Library (web); the `qa` skill at desktop and phone widths before closing.

---

## 5. Task Breakdown

Ten tasks in the RFC's three phases, backend and frontend in separate files.

| # | Task File | Phase | Team | Status |
|---|-----------|-------|------|--------|
| 01 | [Profile data and own-profile routes](./01-profile-data-and-own-profile-routes.task.md) | 1 | Backend | ☐ Open |
| 02 | [Read-only profile view by user id](./02-read-only-profile-view.task.md) | 1 | Backend | ☐ Open |
| 03 | [Billing address constant and API link builders](./03-billing-address-constant.task.md) | 1 | Backend | ☐ Open |
| 04 | [Profile page, password dialog and nav chip](./04-profile-page-password-dialog-nav-chip.task.md) | 1 | Frontend | ☐ Open |
| 05 | [Read-only profile page](./05-read-only-profile-page.task.md) | 1 | Frontend | ☐ Open |
| 06 | [Billing at /billing and settings removed](./06-billing-route-and-settings-removal.task.md) | 1 | Frontend | ☐ Open |
| 07 | [Avatar upload lifecycle](./07-avatar-upload-lifecycle.task.md) | 2 | Backend | ☐ Open |
| 08 | [Avatar field and photo surfaces](./08-avatar-field-and-photo-surfaces.task.md) | 2 | Frontend | ☐ Open |
| 09 | [E-mail change request and confirmation](./09-email-change-request-and-confirmation.task.md) | 3 | Backend | ☐ Open |
| 10 | [E-mail change field and confirmation page](./10-email-change-field-and-confirmation-page.task.md) | 3 | Frontend | ☐ Open |

Dependency graph:

```
01 ──► 02 ──► 05 ──► 08
 │
 ├───► 04 ──► 05
 │      │
 │      ├───► 06
 │      ├───► 08
 │      └───► 10
 ├───► 07 ──► 08
 └───► 09 ──► 10

03 ──► 06        (same release, API first)
```

**Recommended execution order:** `01` → `03` → `02` → `04` → `06` → `05` → `07` → `08` → `09` → `10`.

`03` and `06` ship in the same release (API first), so no built link points at an
address the web does not serve for longer than the deploy itself. Each task is
intended to land as an independent PR with `make lint`, `make test-api`, and
`make test-web` passing.

---

## 6. Decisions recorded (from RFC 0031 "Resolved Decisions")

1. **The profile lives at `/profile`**, not `/settings` — the address says what the page is.
2. **No redirect from `/settings` or `/settings/billing`** — no compatibility routes; delivered e-mails and old bookmarks reach the not-found page, accepted.
3. **Billing moves to `/billing` and `/settings` is eliminated, in this milestone** — one shared constant names the address.
4. **`/profile/{userId}` is read-only for anyone but its owner** — one address per person; nothing links to it yet.
5. **Read-only shows name, photo and *Sobre mim* to any logged-in user; phone and e-mail to the owner and to `admin` / `content_creator` only; never *Financeiro* or *Senha*** — `tutor` sees what a student sees.
6. **The phone carries two marks, WhatsApp and Telegram** — one, both or neither, stored with the number.
7. ***Sobre mim* is 500 characters and accepts Markdown** — sanitised on write; images and raw HTML removed because other people read it.
8. **The owner's *Sobre mim* always opens rendered** — the source is one button away.
9. **E-mail change: current password, then a confirmation link to the new address; `users.email` changes only after the link is opened** — a Google-only account cannot change it; it ships as the last phase.
10. **No moderation of another person's profile, and no admin area for it** — deactivating the account is the existing lever.
11. **On a phone the form comes first**, then *Financeiro* and *Senha*.
12. **The phone layout is part of the design and the canvas is the design base** — one fluid layout, not two.
13. **The password change opens in a dialog** — same endpoint, rules and messages.

---

## 7. Definition of Done (milestone level)

- [ ] All tasks marked Done with every acceptance box checked.
- [ ] All milestone-level acceptance criteria in §3 pass.
- [ ] `make lint`, `make test-api`, and `make test-web` pass green.
- [ ] Pages validated with the `qa` skill at 1280 px and 390 px, in both themes, against the canvas.
- [ ] `CLAUDE.md`, `docs/operations/payments.md` and `docs/product/FEATURES.md` quote `/billing`.
- [ ] Closeout note written at `./closeout-analysis.md`.
- [ ] RFC 0031 status set to `Implemented` in its header and
      `docs/product/RFCs/README.md`; deferred items remain backlog.
- [ ] No diff outside the scope declared in the guardrail.
