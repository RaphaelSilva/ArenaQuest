# Task 07 — Frontend: Catalog playlist reads title, order and duration (Phase 3)

**Status:** 📝 Open
**Milestone:** [32 — Topic page redesign: tabs and video playlist](./milestone.md)
**RFC:** [RFC 0028](../../RFCs/0028-topic-page-redesign-tabbed-topic-page-and-ordered-video-play.md)
**Team:** Frontend Web
**Depends On:** [Task 03](./03-video-playlist-and-materials-list.task.md), [Task 05](./05-media-title-order-and-duration.task.md), [Task 06](./06-backoffice-media-title-and-reorder.task.md)

## Summary

Make the catalog playlist show what staff set. The playlist and the materials list from Task 03 read the media title when one exists, falling back to the file-name title, follow the admin-controlled order the API now returns, and show each video's duration when it is known.

## Dependencies

- [Task 03](./03-video-playlist-and-materials-list.task.md) — the playlist and materials list.
- [Task 05](./05-media-title-order-and-duration.task.md) — the fields and the ordered listing.
- [Task 06](./06-backoffice-media-title-and-reorder.task.md) — the `Media` type's new fields in the web client.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/components/catalog/MediaList/**` and its tests.
  - `apps/web/src/lib/media-display.ts` (title precedence and duration formatting).
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts` (only if a label for the duration is needed).
- **One helper decides the title.** The catalog and the backoffice both use `media-display.ts`, so they never disagree.
- **Unknown is not zero.** A media with no duration shows none.
- **App Router conventions.** The catalog topic routes are client components on the edge runtime today; keep them so. Add no server data fetching.
- **i18n.** No hardcoded user-facing strings under `apps/web/src/{app,components,hooks}/**`. Every label reads from the dictionary; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` must pass.
- **Cloud-agnostic.** No provider SDK; the UI calls the existing clients, which target `NEXT_PUBLIC_API_URL`.
- **No rule changes.** Who may read or write notes, comments, submissions and media is decided by the API and is not touched here.

## Scope

In:
- Title precedence: the stored title, otherwise the file-name title.
- Duration shown as minutes and seconds (hours when needed) on playlist rows that have one.
- The lists render strictly in the API's order.
- Tests for the precedence, the formatting and a missing duration.

Out:
- Thumbnails (RFC 0028 *Deferred*).
- Any backoffice or backend change.

## Acceptance Criteria

- [ ] A media titled in the backoffice shows that title in the playlist; one without shows its file-name title.
- [ ] The playlist order matches the order set in the backoffice after a reload.
- [ ] A video with a stored duration shows it; one without shows nothing in its place and plays normally.
- [ ] No hardcoded user-facing string; new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [ ] The surface is usable at phone, tablet and desktop widths and by keyboard where interactive.
- [ ] Changed files lint clean; `make test-web` green for the affected specs.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; rename and reorder a topic's media in the backoffice and reload the topic as a student.
2. Check a topic whose videos have no duration.
3. `make test-web` and `make lint`; run `check-i18n-coverage.js`.
4. `git diff --stat` confirms only scope-guardrail files changed.
