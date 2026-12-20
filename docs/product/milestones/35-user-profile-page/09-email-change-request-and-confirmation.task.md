# Task 09 — Backend: E-mail change request and confirmation (Phase 3)

**Status:** 📝 Open
**Milestone:** [35 — User profile page](./milestone.md)
**RFC:** [RFC 0031](../../RFCs/0031-user-profile-page-personal-data-photo-bio-and-account-access.md)
**Team:** Backend API
**Depends On:** [Task 01](./01-profile-data-and-own-profile-routes.task.md)

## Summary

Lets a user change the e-mail they sign in with, as a confirmed request and never as a direct write. `POST /v1/me/email-change` takes the new address and the current password and mails a link to the **new** address; `DELETE /v1/me/email-change` cancels a pending request; the anonymous `POST /v1/auth/confirm-email-change` consumes the token, rewrites `users.email`, revokes every refresh token of the user and mails a notice to the old address. From this task on, `pendingEmail` in `GET /v1/me/profile` reports the address awaiting confirmation. Contract: RFC 0031 §8.

## Dependencies

- [Task 01](./01-profile-data-and-own-profile-routes.task.md) — the profile response that carries `pendingEmail`, and the controller.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/api/migrations/0036_create_email_change_requests.sql` — additive; no backfill; rollback is dropping the table.
  - `packages/shared/ports/i-email-change-repository.ts` (new) and the ports index.
  - `apps/api/src/adapters/db/d1-email-change-repository.ts` (new).
  - `apps/api/src/controllers/profile.controller.ts`, `apps/api/src/routes/me/profile.ts`, `apps/api/src/routes/auth/email-change.ts` (new), `apps/api/src/routes/auth/index.ts`, `apps/api/src/container.ts` (the `rl:email-change:` limiter).
  - The mail templates beside the existing password-reset one; `apps/api/src/openapi/**` for the three routes; `apps/api/test/**`.
- **Ports & Adapters.** Requests belong to `IEmailChangeRepository`; mail goes through `IMailer`; the user row is written through `IUserRepository`. No D1 or R2 symbol appears in a port or in the controller.
- **Cloud-agnostic.** No provider SDK call outside `apps/api/src/adapters/`.
- **Validation & results.** Bodies are validated with `@ValidateBody` / `@Body()` on **strict** Zod objects (an unknown key is a `400`, never stripped); the controller returns `ControllerResult<T>` with explicit error branches.
- **Privacy.** No e-mail address, phone number, token or password reaches a log line or an error message.
- **Not an oracle.** A request answers `202` whether or not the new address already belongs to an account; in that case no mail is sent.
- **Tokens.** Stored hashed, one-hour life, single use — the shape of the password-reset tokens. A new request invalidates the user's earlier ones.
- **Confirmation is anonymous and token-bearing.** Mounted under `/auth` beside `activate` and `reset-password`, with their IP-keyed rate limit.
- **Google sign-in is untouched.** `oauth_accounts` is not written; an account with no password cannot request a change.
- **No external auth dependency**; password verification uses the existing auth adapter.

## Scope

In:
- Migration 0036, the port and its D1 adapter.
- Request: password check, rate limit (3 per hour per user), token, the mail to the new address with a link to the web's `/auth/confirm-email`.
- Cancel.
- Confirm: update, consume, revoke all refresh tokens, notice to the old address.
- `pendingEmail` in the profile response.
- Specs for every branch below, asserting the mailer was or was not called.

Out:
- Any change under `apps/web/` — the linked Frontend task owns the screen.
- An admin tool to change someone else's e-mail.
- Setting a password on a Google-only account.

## Acceptance Criteria

- [ ] Migration 0036 applies on a fresh local D1 and passes the migration lint.
- [ ] A request with a wrong current password is `400 InvalidCurrentPassword` and sends no mail.
- [ ] A request from an account with no password is `409 EMAIL_CHANGE_UNAVAILABLE`.
- [ ] A request for an address owned by another account is `202`, stores nothing usable and sends no mail.
- [ ] A valid request is `202`, mails the new address only, and `GET /v1/me/profile` then reports `pendingEmail`; `users.email` is unchanged.
- [ ] The fourth request in an hour is `429`; a second request invalidates the first link.
- [ ] `DELETE` clears the pending request and its link stops working.
- [ ] Confirming a valid token changes `users.email`, leaves the user with no valid refresh token, and mails the old address.
- [ ] A used, expired or unknown token is `400 InvalidToken` and changes nothing; an address taken in the meantime is `409 EMAIL_TAKEN` and the request is consumed.
- [ ] Signing in with Google still resolves the same user after a change.
- [ ] No token or address appears in a log line during the specs.
- [ ] No provider-specific (D1/R2) import leaks into a port or controller.
- [ ] Changed files lint clean; `make test-api` green for the affected specs.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make db-migrate-local` on a fresh replica; inspect `email_change_requests`.
2. `make test-api` — request, cancel and confirm specs pass.
3. `make dev-api` with the console mailer — run the whole flow, reading the link from the console; sign in with the new address.
4. `git diff --stat` confirms only scope-guardrail files changed.
