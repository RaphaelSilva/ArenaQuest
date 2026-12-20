# Task 01 — Backend: Profile data and own-profile routes (Phase 1)

**Status:** ✅ Done
**Milestone:** [35 — User profile page](./milestone.md)
**RFC:** [RFC 0031](../../RFCs/0031-user-profile-page-personal-data-photo-bio-and-account-access.md)
**Team:** Backend API

## Summary

Gives the product a profile the caller can read and write. A new `user_profiles` table (migration 0035, one row per user, created on first write) holds the phone, its two marks (WhatsApp, Telegram), the *Sobre mim* text and the avatar columns that Task 07 will use. `GET /v1/me/profile` returns the caller's `id`, `name`, `email`, `phone`, `phoneWhatsapp`, `phoneTelegram`, `bio`, `avatarUrl`, `hasPassword` and `pendingEmail`; `PATCH /v1/me/profile` writes `name`, `phone`, the two marks and `bio`. In this task `avatarUrl` and `pendingEmail` are always `null`. The shared limits, the phone normaliser and the bio sanitiser introduced here are what the web validates with and what Tasks 02, 07 and 09 build on. Contract: RFC 0031 §4 and §5.

## Dependencies

- None — independent. First task of the milestone.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/api/migrations/0035_create_user_profiles.sql` — additive; no backfill (a user with no row reads as empty); rollback is dropping the table.
  - `packages/shared/domain/profile/limits.ts`, `packages/shared/domain/profile/bio.ts`, `packages/shared/domain/contact/phone.ts` (new) and their tests.
  - `packages/shared/types/entities.ts` — `Entities.Identity.Profile` only.
  - `packages/shared/ports/i-user-profile-repository.ts` (new) and the ports index.
  - `apps/api/src/adapters/db/d1-user-profile-repository.ts` (new).
  - `apps/api/src/controllers/profile.controller.ts`, `apps/api/src/routes/me/profile.ts` (new), `apps/api/src/routes/me/index.ts`, `apps/api/src/container.ts`.
  - `apps/api/src/openapi/components/entities.ts` — the `Profile` schema; `apps/api/openapi.json` regenerated.
  - `packages/shared/domain/storage/key-owners.ts`, `packages/shared/ports/i-storage-reference-repository.ts`, `apps/api/src/adapters/db/d1-storage-reference-repository.ts` — the two avatar key columns registered, the `avatars/` prefix and the `avatar` / `avatar-pending` reference kinds with their readers. The migration creates those columns, and the registry coverage test refuses an unregistered `*_key` column.
  - `apps/api/test/**` — the specs for the above.
- **Ports & Adapters.** The profile belongs to `IUserProfileRepository`; the name is written through the existing `IUserRepository.update`, which already refuses the `system` user. No D1 or R2 symbol appears in a port or in the controller.
- **Cloud-agnostic.** No provider SDK call outside `apps/api/src/adapters/`.
- **Validation & results.** Bodies are validated with `@ValidateBody` / `@Body()` on **strict** Zod objects (an unknown key is a `400`, never stripped); the controller returns `ControllerResult<T>` with explicit error branches.
- **Privacy.** No e-mail address, phone number, token or password reaches a log line or an error message.
- **Single sources.** `AVATAR_MAX_BYTES` is read from the shared media table, not restated. `normalizePhone` applies the rule `normalizeWhatsapp` already applies (strip non-digits, accept 10–15).
- **Bio.** `sanitizeProfileBio` runs the shared `sanitizeMarkdown`, trims, turns image syntax into its alt text and removes raw HTML tags; the 500-character limit is counted on the result.
- **Marks.** Clearing the phone stores both marks as false in the same statement as the write.

## Scope

In:
- Migration 0035 with the columns of RFC §4, including the six avatar columns left unused here.
- Shared limits (`PROFILE_NAME_MIN`, `PROFILE_NAME_MAX`, `PROFILE_BIO_MAX = 500`, `AVATAR_MAX_BYTES`), `normalizePhone`, `sanitizeProfileBio`, the redefined `Profile` entity and the repository port.
- The D1 adapter: read by user id with a left join (no insert on read), upsert of the fields present.
- `GET` and `PATCH /v1/me/profile` behind the `/me` auth guard, for any role, with `Cache-Control: private, no-store`.
- `hasPassword` derived from the stored password hash being non-empty.
- Field errors carrying `meta.field` so the page can place them.
- The storage key registry entries and reference readers for the avatar columns (no route uses them yet).
- Unit tests for the two shared helpers; adapter and route specs for every branch below.

Out:
- Any change under `apps/web/` — the linked Frontend task owns the screen.
- The read by user id (`getPublic`, `getContact`) — Task 02.
- Any avatar route or storage call — Task 07. Any e-mail change — Task 09.

## Acceptance Criteria

- [x] Migration 0035 applies on a fresh local D1 and passes the migration lint.
- [x] `GET /v1/me/profile` without a token is `401`; for a user with no profile row it returns `phone: null`, both marks `false`, `bio: ''`, and creates no row.
- [x] `PATCH` with `{ "email": "x@y.z" }` is `400` and changes nothing; `PATCH` with `{}` is `400`.
- [x] A 1-character and an 81-character name are `400` with `meta.field = 'name'`.
- [x] A 9-digit and a 16-digit phone are `400`; `+55 (11) 98765-4321` is stored and returned as `5511987654321`; `null` and `''` clear it.
- [x] `{ "phoneWhatsapp": true }` with no phone stored or sent is `400`; a body clearing `phone` stores both marks as `0`; a number can hold both, one or none.
- [x] A bio of 501 characters after sanitising is `400`; one of 500 is stored. `![x](https://example.com/p.png)` is stored as `x`; `<b>bold</b>` is stored without its tags.
- [x] `hasPassword` is `false` for an account whose password hash is empty.
- [x] Every response carries `Cache-Control: private, no-store`.
- [x] The storage key registry coverage spec passes with `user_profiles.avatar_key` and `avatar_pending_key` registered.
- [x] No provider-specific (D1/R2) import leaks into a port or controller.
- [x] Changed files lint clean; `make test-api` green for the affected specs.
- [x] No diff outside the scope guardrail.

## Verification Plan

1. `make db-migrate-local` on a fresh replica; inspect `user_profiles` for the defaults and the two `CHECK`s.
2. `make test-api` — the shared helpers, the adapter and the route specs pass.
3. `make dev-api` — read and write the profile as each seeded role, including the error cases above.
4. `make cf-typegen` is not needed (no binding changes); confirm the OpenAPI document lists `Profile`.
5. `git diff --stat` confirms only scope-guardrail files changed.
