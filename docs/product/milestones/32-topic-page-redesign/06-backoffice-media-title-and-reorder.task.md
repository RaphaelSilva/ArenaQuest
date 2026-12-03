# Task 06 — Frontend: Backoffice media title and reorder (Phase 3)

**Status:** 📝 Open
**Milestone:** [32 — Topic page redesign: tabs and video playlist](./milestone.md)
**RFC:** [RFC 0028](../../RFCs/0028-topic-page-redesign-tabbed-topic-page-and-ordered-video-play.md)
**Team:** Frontend Web
**Depends On:** [Task 05](./05-media-title-order-and-duration.task.md)

## Summary

Let staff title and order a topic's media in the backoffice. Each row of the admin media list gains an inline title field, and the list can be reordered by dragging or with *move up* / *move down* buttons. Both actions call the routes delivered by Task 05; the web client and its `Media` type gain the new fields here, for this task and for Tasks 07 and 08.

## Dependencies

- [Task 05](./05-media-title-order-and-duration.task.md) — the title and reorder routes and the new media fields.
- Existing `apps/web/src/components/admin/MediaList.tsx` and the admin media calls in `apps/web/src/lib/topics-api.ts`.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/components/admin/MediaList.tsx` and its tests.
  - `apps/web/src/lib/topics-api.ts` (the `Media` type's new fields; `updateMedia`, `reorderMedia`).
  - `apps/web/src/lib/media-display.ts` (the fallback shown as the title field's placeholder).
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts`.
- **Reordering must work without a pointer.** The *move up* / *move down* buttons are the keyboard and touch path; dragging is an addition, not the only way.
- **No new dependency** for drag and drop unless one is already in `apps/web`; otherwise use native drag events.
- **A stale list is recoverable.** When reorder answers `400`, the list reloads and the user is told why.
- **App Router conventions.** The catalog topic routes are client components on the edge runtime today; keep them so. Add no server data fetching.
- **i18n.** No hardcoded user-facing strings under `apps/web/src/{app,components,hooks}/**`. Every label reads from the dictionary; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` must pass.
- **Cloud-agnostic.** No provider SDK; the UI calls the existing clients, which target `NEXT_PUBLIC_API_URL`.
- **No rule changes.** Who may read or write notes, comments, submissions and media is decided by the API and is not touched here.

## Scope

In:
- An inline title field per media row, saved on blur or Enter, with the file-name-derived title as placeholder and a way to clear it.
- Reordering by drag and by *move up* / *move down*, sending the whole ordered list once per change.
- Success and error feedback for both actions, including the stale-list reload.
- The list renders in the API's order.
- Client methods and type fields, dictionary keys, and component tests covering the request payloads and the stale-list path.

Out:
- The student catalog — Task 07.
- Reading the video duration at upload — Task 08.
- Any backend change.

## Acceptance Criteria

- [ ] Editing a title issues one `PATCH` with the trimmed title; clearing it sends null and the row falls back to the file-name title.
- [ ] Moving a row issues one reorder request carrying every media id of the topic in the new order, and the list reflects it after a reload.
- [ ] Every row can be moved to any position using only the keyboard.
- [ ] A `400` from reorder reloads the list and shows a message; no row is lost from view.
- [ ] A `content_creator` can use both controls.
- [ ] No hardcoded user-facing string; new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [ ] The surface is usable at phone, tablet and desktop widths and by keyboard where interactive.
- [ ] Changed files lint clean; `make test-web` green for the affected specs.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; as `admin` and as `content_creator`, rename and reorder media on a topic, then confirm the order in the student catalog once Task 07 is in.
2. Upload a file in a second tab, reorder in the first, and confirm the stale-list recovery.
3. Reorder using only the keyboard.
4. `make test-web` and `make lint`; run `check-i18n-coverage.js`.
5. `git diff --stat` confirms only scope-guardrail files changed.
