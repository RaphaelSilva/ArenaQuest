# Task 02 — Backend: Read-only profile view by user id (Phase 1)

**Status:** 📝 Open
**Milestone:** [35 — User profile page](./milestone.md)
**RFC:** [RFC 0031](../../RFCs/0031-user-profile-page-personal-data-photo-bio-and-account-access.md)
**Team:** Backend API
**Depends On:** [Task 01](./01-profile-data-and-own-profile-routes.task.md)

## Summary

Adds the one route that reads **another** user's profile: `GET /v1/users/{id}/profile`, for any authenticated role. It returns `id`, `name`, `bio`, `avatarUrl` (always `null` until Task 07) and `contact`. `contact` — e-mail, phone and the two marks — is filled only when the caller is the profile's owner or holds `admin` or `content_creator`; for `tutor` and `student` it is `null`. The privacy rule is structural: contact data is read by a second statement that is never executed for a caller who may not see it. Any miss is the same `404`. Task 05 renders this view. Contract: RFC 0031 §10.

## Dependencies

- [Task 01](./01-profile-data-and-own-profile-routes.task.md) — hard dependency: the table, the port and the controller it extends.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `packages/shared/ports/i-user-profile-repository.ts` — `getPublic` and `getContact`.
  - `apps/api/src/adapters/db/d1-user-profile-repository.ts` — the two statements.
  - `apps/api/src/controllers/profile.controller.ts` — the view method.
  - `apps/api/src/routes/public/profiles.ts` (new), `apps/api/src/routes/public/index.ts`, `apps/api/src/container.ts`.
  - `apps/api/src/openapi/components/entities.ts` — the `UserProfileView` schema.
  - `apps/api/test/**` — the specs for the above.
- **Ports & Adapters.** `getPublic` and `getContact` are two port methods, so the separation survives a change of store. No D1 or R2 symbol appears in a port or in the controller.
- **Cloud-agnostic.** No provider SDK call outside `apps/api/src/adapters/`.
- **Validation & results.** Bodies are validated with `@ValidateBody` / `@Body()` on **strict** Zod objects (an unknown key is a `400`, never stripped); the controller returns `ControllerResult<T>` with explicit error branches.
- **Privacy.** No e-mail address, phone number, token or password reaches a log line or an error message.
- **Two statements, not a filtered field.** `getPublic` selects name, bio and avatar columns and nothing else. `getContact` is called only for the owner, `admin` and `content_creator`. A single query whose result is trimmed in the controller is not acceptable.
- **No oracle.** An unknown id and a user whose status is not `active` (inactive, pending, banned, `system`) answer the same `404` body; the route never answers `403`.
- **Mounting.** Under `routes/public/` — the directory for authenticated, non-admin routes — behind `authGuard`. No rate limit of its own.

## Scope

In:
- The two port methods and their D1 statements.
- The controller method deciding, from the caller's id and roles, whether contact is read.
- The route, its OpenAPI entry and `Cache-Control: private, no-store`.
- Specs for each viewer role, for the owner, and for every kind of miss.

Out:
- Any change under `apps/web/` — the linked Frontend task owns the screen.
- `hasPassword`, `pendingEmail`, roles, status or timestamps in the view, for any caller.
- Any moderation or staff write on someone else's profile.

## Acceptance Criteria

- [ ] Without a token the route is `401`.
- [ ] As a `student` and as a `tutor`, the response has `contact: null`, and a spec asserts the contact statement was not executed.
- [ ] As an `admin` and as a `content_creator`, `contact` carries the e-mail, the phone (digits or `null`) and both marks.
- [ ] The owner reading their own id receives `contact`.
- [ ] An unknown id, and an inactive, a pending, a banned and the `system` user, all answer `404` with an identical body.
- [ ] The response has no key beyond `id`, `name`, `bio`, `avatarUrl`, `contact`.
- [ ] No provider-specific (D1/R2) import leaks into a port or controller.
- [ ] Changed files lint clean; `make test-api` green for the affected specs.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make test-api` — the role matrix and the miss cases pass.
2. `make dev-api` — call the route as each seeded role against another seeded user.
3. Deactivate a local user and confirm the `404` matches the one for a random UUID byte for byte.
4. `git diff --stat` confirms only scope-guardrail files changed.
