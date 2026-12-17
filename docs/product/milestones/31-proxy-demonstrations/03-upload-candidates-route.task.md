# Task 03 — Backend: Upload candidates route (Phase 1)

**Status:** 📝 Open
**Milestone:** [31 — Proxy demonstrations](./milestone.md)
**RFC:** [RFC 0027](../../RFCs/0027-proxy-demonstrations-staff-upload-a-submission-on-behalf-of-.md)
**Team:** Backend API

## Summary

Gives staff a way to find the person they are uploading for. `GET
/v1/topics/{id}/submissions/candidates` is a staff-only, cursor-paginated search over the users
who can read the topic: students and tutors whose effective access set contains it, plus the
other `admin` and `content_creator` accounts, minus the caller. Each row carries an id, a name,
the user's group names and whether they are staff — never an e-mail address. It is backed by one
new read on the enrollment port, the reverse of the existing user-to-topics resolution. The set
this route lists is exactly the set Task 02's presign accepts; Task 04's picker consumes it.

## Dependencies

- None — independent of Tasks 01 and 02. Ordered beside them only because Task 04 needs both.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `packages/shared/ports/i-enrollment-repository.ts` — one added read,
    `listUsersWithTopicAccess`.
  - `apps/api/src/adapters/db/d1-enrollment-repository.ts` — its implementation only.
  - `apps/api/src/controllers/submissions.controller.ts` and
    `apps/api/src/routes/submissions.router.ts` — the candidates handler and route.
  - `apps/api/src/openapi/components/entities.ts` and `apps/api/openapi.json` — the response
    schema.
  - `apps/api/test/db/` and `apps/api/test/{controllers,routes}/` — the specs for the read and
    the route.
- **Not under `/v1/admin/users`.** That router is `ADMIN`-only; this route lives on the
  submissions router so a content creator can call it, and it must not widen what the admin
  users API exposes.
- **Route order.** Registered before the `{sid}` routes, as `summary` is, so `candidates` is
  never read as a submission id.
- **Access.** Caller must be `admin` or `content_creator` (`403` otherwise); the topic must be
  published and not archived (`404`).
- **Query.** `q` is required, at least 2 characters, matched case-insensitively against the
  name; results ordered by name, 20 per page, with the opaque keyset cursor from
  `routes/_shared/cursor.ts` (`400 InvalidCursor` on a malformed one).
- **Privacy.** Only `id`, `name`, `groups` and `staff`. Inactive users are never returned.
  The response carries `Cache-Control: private, no-store`, like the rest of the router.
- **Ports & Adapters / Cloud-agnostic.** The recursive resolution lives in the D1 adapter; the
  controller sees the port.

## Scope

In:
- `listUsersWithTopicAccess(topicId, { q, page })` on the port and its D1 implementation,
  covering user grants, group grants and grants on an ancestor topic, unioned with staff roles.
- The controller method and the route, with role, topic, query and cursor validation.
- The OpenAPI schema for the page.
- Tests: a student with a direct grant, with a group grant and with a grant on an ancestor are
  each listed; a student without access, an inactive user and the caller are not; other staff
  are listed with `staff: true`; pagination is stable across pages; the `403`, `404` and `400`
  branches.

Out:
- Any change to `getEffectiveAccessTopicIds` or to enrollment writes.
- Any change under `routes/admin/**`.
- The picker UI — Task 04.

## Acceptance Criteria

- [ ] A student or a tutor calling the route gets `403`; a draft or archived topic gets `404`;
      a `q` shorter than 2 characters gets `400`; a malformed cursor gets `400 InvalidCursor`.
- [ ] Students reaching the topic through a direct grant, a group grant or an ancestor grant
      are each returned, with their group names.
- [ ] A student without access, an inactive user and the caller are never returned.
- [ ] Other `admin` and `content_creator` accounts are returned with `staff: true`.
- [ ] No row carries an e-mail address or any field beyond `id`, `name`, `groups`, `staff`.
- [ ] Results are ordered by name, 20 per page, and following `nextCursor` neither repeats nor
      skips a user.
- [ ] Every user the route returns is accepted as `onBehalfOf` by presign, and a user it omits
      for lack of access is refused.
- [ ] No provider-specific (D1/R2) import leaks into a port or controller.
- [ ] Changed files lint clean; `make test-api` green for the affected specs.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make test-api` — the enrollment read and the route specs pass.
2. `make dev-api` with the local seed: call the route as admin, content creator, tutor and
   student; search a name with and without access to the topic; page through a broad query.
3. Confirm `GET /v1/admin/users` still answers `403` to a content creator.
4. `git diff --stat` confirms only scope-guardrail files changed.
