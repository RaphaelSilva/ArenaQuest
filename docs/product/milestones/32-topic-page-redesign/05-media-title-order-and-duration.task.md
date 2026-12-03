# Task 05 — Backend: Media title, order and duration (Phase 3)

**Status:** 📝 Open
**Milestone:** [32 — Topic page redesign: tabs and video playlist](./milestone.md)
**RFC:** [RFC 0028](../../RFCs/0028-topic-page-redesign-tabbed-topic-page-and-ordered-video-play.md)
**Team:** Backend API

## Summary

Give a media record the three things a playlist needs: an optional **title**, an admin-controlled **position** within its topic, and an optional **duration**. One additive migration adds the columns and backfills the position from today's order (oldest first), so nothing visibly moves. Listing a topic's media returns it by position; creating or moving a media appends it at the end of its topic. Two new admin routes edit the title of one media and reorder a topic's media in one atomic write, and the existing finalize route accepts an optional duration. The catalog and the backoffice tasks (06, 07, 08) build on this contract.

## Dependencies

- None — independent of the frontend tasks 01–04 and may run in parallel with them.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/api/migrations/**` — one additive migration; its number is the next free one when the task starts (RFC 0023, RFC 0027 and M30 may land first).
  - `packages/shared/types/entities.ts`, `packages/shared/ports/i-media-repository.ts`.
  - `apps/api/src/adapters/db/d1-media-repository.ts`.
  - `apps/api/src/controllers/admin-media.controller.ts`, `apps/api/src/routes/admin/topics.ts`.
  - `apps/api/src/openapi/components/entities.ts`.
  - `apps/api/test/**` — repository, controller and route specs.
- **Migration safety.** Additive only: title nullable, position not null with default 0, duration nullable, plus an index on topic and position. The backfill gives each topic's media consecutive positions in `created_at`, then `id` order. Rollback is dropping the three columns and the index; no existing column changes.
- **Total order.** Listing orders by position, then creation time, then id, so two rows sharing a position still come back in a stable order. Concurrent uploads may share a position; that is accepted and cleared by the next reorder.
- **No new role rule.** Both routes sit under the existing admin umbrella guard (`admin`, `content_creator`), like the other media routes.
- **Response compatibility.** The media response only gains fields; the importer, `aq-mcp` and the demo seed must keep working unchanged.
- **Ports & Adapters.** The new behaviour belongs to `IMediaRepository`; only `D1MediaRepository` knows the store. No D1 or R2 symbol leaks into a port or controller.
- **Cloud-agnostic.** No provider SDK call outside `apps/api/src/adapters/`.
- **Validation & results.** Bodies are validated with strict Zod schemas through `@ValidateBody` / `@Body()` (an unknown key is a `400`); the controller returns `ControllerResult<T>` with explicit error branches.

## Scope

In:
- The migration and its backfill.
- `title`, `sortOrder` and `durationSeconds` on the media entity and the OpenAPI schema.
- Port and adapter: update a media's title; reorder a topic's media atomically; append position on create and on move to another topic; ordered listing.
- `PATCH /v1/admin/topics/{topicId}/media/{mediaId}` — sets or clears the title (trimmed, 1–120 characters, or null); `404` when the media is not on that topic.
- `POST /v1/admin/topics/{topicId}/media/reorder` — takes every ready media id of the topic exactly once and returns the media in the new order; `400` when the set differs from the topic's current ready media, changing no row.
- Finalize accepts an optional duration in whole seconds (1–86 400), stored as given.
- Tests for each branch: validation, not-found, stale reorder, role (`student` gets `403`, `content_creator` succeeds), ordering after create, move and reorder, and the backfill.

Out:
- Any frontend change — Tasks 06, 07 and 08.
- Thumbnails or any second stored object per video (RFC 0028 *Deferred*).
- Titles or order from the bulk importer, `aq-mcp` or the demo seed.
- Server-side duration probing or transcoding.

## Acceptance Criteria

- [ ] After the migration, listing any topic's media returns the same order it returned before (oldest first), with consecutive positions.
- [ ] A reorder is reflected by the next listing, and is all-or-nothing: a request with a missing, duplicated or foreign id answers `400` and no position changes.
- [ ] A new upload and a media moved from another topic both appear last in the target topic.
- [ ] Setting a title returns it on the media; sending null clears it; a 121-character title and an unknown body key each answer `400`.
- [ ] Finalize stores a valid duration and rejects a non-integer or out-of-range one with `400`; omitting it leaves the field null.
- [ ] A `student` gets `403` on both new routes; a `content_creator` and an `admin` succeed.
- [ ] No provider-specific (D1/R2) import leaks into a port or controller.
- [ ] Changed files lint clean; `make test-api` green for the affected specs.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make db-reset-local` and confirm the migration applies cleanly; inspect a topic's media positions.
2. `make test-api` — the media repository, controller and route specs pass.
3. `make dev-api` — exercise both routes and finalize with curl, including the error cases.
4. `node scripts/demo/ci-check.mjs` — the demo seed still passes against the new schema.
5. `git diff --stat` confirms only scope-guardrail files changed.
