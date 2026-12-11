# Task 02 — Backend: Proxy presign, uploader finalize and author-keyed mission hook (Phase 1)

**Status:** 📝 Open
**Milestone:** [31 — Proxy demonstrations](./milestone.md)
**RFC:** [RFC 0027](../../RFCs/0027-proxy-demonstrations-staff-upload-a-submission-on-behalf-of-.md)
**Team:** Backend API
**Depends On:** [Task 01](./01-uploaded-by-schema-and-repository.task.md)

## Summary

Delivers the proxy upload itself. `POST /v1/topics/{id}/submissions/presign` accepts an optional
`onBehalfOf` user id: when it names someone other than the caller, an `admin` or
`content_creator` creates a pending submission that belongs to that person — their author id,
their storage prefix, their quotas — recorded with the caller as uploader and always `private`.
The uploader may then finalize the row, and delete it only while it is still `pending`; on a
`ready` row they are any other staff member. Proxy presigns draw on their own rate budget, the
mission hook after finalize, edit and delete is evaluated for the submission's **author**, and
`uploadedBy` is returned to the author and to staff but never to classmates. Task 04 calls
this contract from the upload form.

## Dependencies

- [Task 01](./01-uploaded-by-schema-and-repository.task.md) — hard dependency: the column and
  the port fields this task writes and reads.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/api/src/controllers/submissions.controller.ts` — presign, the ownership guard used by
    finalize and delete, and the per-scope redaction of `uploadedBy`.
  - `apps/api/src/routes/submissions.router.ts` — the body field, the response codes, and the
    mission hook's user.
  - `apps/api/src/container.ts` — the second limiter and its place in the engagement context.
  - `apps/api/src/openapi/components/entities.ts` and `apps/api/openapi.json` — the presign body
    and the new error.
  - `apps/api/test/{controllers,routes}/submissions*.spec.ts` and the mission hook or evidence
    spec that proves the credit.
- **Today's path is frozen.** A presign with no `onBehalfOf`, or with the caller's own id, must
  take the existing path unchanged; the existing specs pass unmodified.
- **Order of checks** on a proxy presign, each with its own answer: caller role (`403`),
  visibility not `shared` (`400 SUBMISSION_PROXY_PRIVATE_ONLY`), target exists, is active and
  can read the topic by the catalog gate evaluated **for the target** (`404`), proxy rate limit
  (`429`), type and size as today, then the quota-guarded insert on the target's counts (`409
  SUBMISSION_QUOTA` carrying the target's usage).
- **No lent bypass.** Staff skip the access set for themselves; a student target must be in
  their own effective access set. A staff target passes on any published, non-archived topic.
- **Rate limit.** Prefix `rl:submissions-proxy:`, keyed on the caller, 120 per hour, failing
  open like the existing limiter. A proxy presign does not consume the caller's own 30 per hour.
- **Mission hook.** Still runs after the write, best-effort, never changing the response; only
  the user it is evaluated for changes.
- **Ports & Adapters / Cloud-agnostic.** No D1, R2 or KV symbol in the controller; the limiter
  is injected as `IRateLimiter`.

## Scope

In:
- `onBehalfOf` on the presign body and its validation.
- The proxy branch of presign with the checks above; the row written with author = target,
  uploader = caller, `private`, key under the target's prefix.
- The ownership guard: finalize open to author or uploader; delete open to the uploader only
  while the row is `pending`; edit and everything else author-only as today.
- The second limiter, wired per request.
- The mission hook after finalize, edit and delete evaluated for the record's author — the
  delete path returns the author id to the router for this.
- `uploadedBy` populated for the author and for staff views, `null` in the `class` scope and in
  a non-staff read of someone else's shared submission.
- Tests for every branch listed under Acceptance Criteria.

Out:
- The candidates route — Task 03.
- Any uploader right on a `ready` row, an undo window, an accept step, `tutor` access.
- Any change to mission rules, evidence queries or reward keys.
- Any frontend change — Task 04.

## Acceptance Criteria

- [ ] `onBehalfOf` sent by a student or a tutor answers `403`.
- [ ] `onBehalfOf` with `visibility: 'shared'` answers `400 SUBMISSION_PROXY_PRIVATE_ONLY`.
- [ ] `onBehalfOf` naming a missing user, an inactive user, or a student outside the topic's
      access answers `404`; naming a staff colleague on a published topic succeeds.
- [ ] A successful proxy presign answers `201` with a row whose author is the target, whose
      uploader is the caller, whose visibility is `private` and whose key starts with
      `submissions/{targetId}/`.
- [ ] The target's usage counts the row and the caller's does not; an over-quota target answers
      `409 SUBMISSION_QUOTA` with the target's `used` and `limit`.
- [ ] The uploader's finalize answers `200`; the uploader's DELETE answers `204` on a `pending`
      row and `403` on a `ready` one; the uploader's PATCH answers `403`.
- [ ] The 121st proxy presign in an hour answers `429` with `Retry-After`, while the caller's
      own presign budget is unaffected, and the reverse.
- [ ] A student enrolled in a mission with a `submissions_on_topic` step on the topic has the
      step credited when the uploader finalizes, and the reward rows carry the student's id.
- [ ] `uploadedBy` is set in `scope=mine` for the owner and in `scope=all` for staff, and is
      `null` in `scope=class`.
- [ ] The pre-existing submission specs pass unmodified.
- [ ] No provider-specific (D1/R2/KV) import leaks into a port or controller.
- [ ] Changed files lint clean; `make test-api` green for the affected specs.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make test-api` — the controller, router and mission specs pass.
2. `make dev-api` with the local seed: as a content creator, presign for a student, PUT the
   file, finalize; read the student's `scope=mine` and the staff `scope=all`.
3. Repeat the error cases: as a student, with `shared`, for a student without access, for an
   over-quota student.
4. Confirm the student's mission step and XP on the local replica after the finalize.
5. `git diff --stat` confirms only scope-guardrail files changed.
