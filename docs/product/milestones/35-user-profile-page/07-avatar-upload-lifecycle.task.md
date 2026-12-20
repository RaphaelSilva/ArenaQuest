# Task 07 — Backend: Avatar upload lifecycle (Phase 2)

**Status:** 📝 Open
**Milestone:** [35 — User profile page](./milestone.md)
**RFC:** [RFC 0031](../../RFCs/0031-user-profile-page-personal-data-photo-bio-and-account-access.md)
**Team:** Backend API
**Depends On:** [Task 01](./01-profile-data-and-own-profile-routes.task.md)

## Summary

Gives a profile its photo, on the upload lifecycle the product already uses for event flyers and submissions, reduced to one object per user. `POST /v1/me/profile/avatar/presign` reserves a key under `avatars/{userId}/` and returns a presigned PUT; `POST …/avatar/finalize` verifies the stored object and promotes it; `DELETE /v1/me/profile/avatar` removes it. From this task on, `avatarUrl` in both profile responses is a presigned GET with a one-hour life. The key columns join the storage key registry so the admin storage audit names an avatar's owner, and the daily run clears uploads abandoned for 24 hours. Contract: RFC 0031 §6.

## Dependencies

- [Task 01](./01-profile-data-and-own-profile-routes.task.md) — the table (avatar columns included), the port and the controller. If [Task 02](./02-read-only-profile-view.task.md) has landed, its `avatarUrl` is filled here too.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `packages/shared/ports/i-user-profile-repository.ts` — `setPendingAvatar`, `promotePendingAvatar`, `clearAvatar`, `listStalePending`.
  - `packages/shared/ports/i-storage-reference-repository.ts` — the `avatar` and `avatar-pending` kinds.
  - `packages/shared/domain/storage/key-owners.ts` — the two key columns and the `avatars/` prefix.
  - `apps/api/src/adapters/db/d1-user-profile-repository.ts`, `apps/api/src/adapters/db/d1-storage-reference-repository.ts`.
  - `apps/api/src/controllers/profile.controller.ts`, `apps/api/src/routes/me/profile.ts`, `apps/api/src/container.ts` (the `rl:avatar:` limiter).
  - `apps/api/src/jobs/sweep-pending-avatars.ts` (new) and its single call in the daily branch of `scheduled()` in `apps/api/src/index.ts`.
  - `apps/api/src/openapi/**` for the three routes; `apps/api/test/**`.
- **Ports & Adapters.** Object storage is reached only through the existing storage port; the profile port owns the pending and live key columns. No D1 or R2 symbol appears in a port or in the controller.
- **Cloud-agnostic.** No provider SDK call outside `apps/api/src/adapters/`.
- **Validation & results.** Bodies are validated with `@ValidateBody` / `@Body()` on **strict** Zod objects (an unknown key is a `400`, never stripped); the controller returns `ControllerResult<T>` with explicit error branches.
- **Privacy.** No e-mail address, phone number, token or password reaches a log line or an error message.
- **Single source for limits.** Allowed types and the size ceiling come from the shared media table.
- **Order of operations.** On finalize the pending key is promoted in one statement and only then is the displaced object deleted; on a failed verification the uploaded object and the pending columns are cleared and the previous photo is untouched.
- **Verification.** Stored length equals the declared size and stays under the ceiling; the stored type matches when storage reports one; the first bytes carry a JPEG, PNG or WebP signature.
- **`src/index.ts` exports handlers only.** The sweep is a plain function in `src/jobs/`, called in its own `finally` beside the submissions sweep.
- **No public URL.** Photos are served by presigned GET only.

## Scope

In:
- The three routes with their error branches and the per-user rate limit (10 per hour).
- `avatarUrl` in `GET /v1/me/profile` and in the read-only view.
- Registry entries and reference resolution so the storage audit reports owner id and name.
- The sweep: pending keys older than 24 h, batches of 100, counts only in the log.
- Specs for each branch, the registry, and the sweep.

Out:
- Any change under `apps/web/` — the linked Frontend task owns the screen.
- Any image processing on the server.
- Showing photos anywhere but the two profile responses.

## Acceptance Criteria

- [ ] Presign with a non-image type or a size over the ceiling is `400`; the eleventh presign in an hour is `429`.
- [ ] A second presign deletes the earlier pending object.
- [ ] Finalize with nothing pending is `409 AVATAR_NOT_PENDING`.
- [ ] An object whose bytes are not an image ends in `422 UPLOAD_MISMATCH`, leaves no object and no pending columns, and the previous `avatarUrl` still resolves.
- [ ] After a successful replace exactly one object exists under `avatars/{userId}/`.
- [ ] `DELETE` leaves no object and is `200` when there was no photo.
- [ ] `avatarUrl` is a presigned GET in both profile responses, `null` without a photo.
- [ ] The storage audit lists an avatar object with its owner; no avatar key is reported as an orphan.
- [ ] A pending upload older than 24 h is removed by the sweep with its object; a younger one is kept.
- [ ] No provider-specific (D1/R2) import leaks into a port or controller.
- [ ] Changed files lint clean; `make test-api` green for the affected specs.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make test-api` — route, adapter, registry and sweep specs pass.
2. `make dev-api` — run presign → PUT → finalize with a real JPEG, then with a text file renamed `.jpg`.
3. List the local bucket under `avatars/` after replace and after delete.
4. Run the worker's module check (a local `wrangler dev` start) to confirm `src/index.ts` still loads.
5. `git diff --stat` confirms only scope-guardrail files changed.
