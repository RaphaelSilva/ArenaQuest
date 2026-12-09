# Task 08 — Frontend: Uploader captures video duration (Phase 4)

**Status:** ✅ Done
**Milestone:** [32 — Topic page redesign: tabs and video playlist](./milestone.md)
**RFC:** [RFC 0028](../../RFCs/0028-topic-page-redesign-tabbed-topic-page-and-ordered-video-play.md)
**Team:** Frontend Web
**Depends On:** [Task 05](./05-media-title-order-and-duration.task.md)

## Summary

Record how long a video is when staff upload it. Before finalize, the backoffice uploader reads the duration from the chosen video file in the browser and sends it with the finalize call that Task 05 extended. A file whose metadata cannot be read uploads normally, with no duration.

## Dependencies

- [Task 05](./05-media-title-order-and-duration.task.md) — finalize accepting an optional duration.
- Existing `MediaUploader.tsx`, `media-upload-target.ts`, `use-topic-media-target.ts` and the finalize call in `apps/web/src/lib/topics-api.ts`.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/components/admin/MediaUploader.tsx`, `media-upload-target.ts`, `use-topic-media-target.ts` and their tests.
  - `apps/web/src/lib/topics-api.ts` (the finalize call's optional duration).
  - `apps/web/src/lib/media-duration.ts` (new — reading the duration from a file).
- **Never block an upload.** Reading the duration is best-effort with a short timeout; any failure means the upload proceeds without it.
- **Videos only.** No duration is read or sent for other media types.
- **No new dependency.** The browser's own media element reads the metadata.
- **App Router conventions.** The catalog topic routes are client components on the edge runtime today; keep them so. Add no server data fetching.
- **i18n.** No hardcoded user-facing strings under `apps/web/src/{app,components,hooks}/**`. Every label reads from the dictionary; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` must pass.
- **Cloud-agnostic.** No provider SDK; the UI calls the existing clients, which target `NEXT_PUBLIC_API_URL`.
- **No rule changes.** Who may read or write notes, comments, submissions and media is decided by the API and is not touched here.

## Scope

In:
- Read the duration of a video file in the browser before finalize, rounded to whole seconds.
- Send it with finalize when it is a valid value; omit it otherwise.
- Release any object URL created for the read.
- Tests: a readable file sends the duration; an unreadable or timed-out one finalizes without it; a PDF sends none.

Out:
- Durations for media already uploaded, and for the bulk importer or `aq-mcp` — they stay empty.
- Showing the duration — Task 07.
- Any backend change.

## Acceptance Criteria

- [x] Uploading an `mp4` through the backoffice stores its duration, and the catalog playlist shows it (with Task 07).
- [x] A video whose metadata cannot be read still uploads and reaches `ready`, with no duration.
- [x] Uploading a PDF or an image sends no duration.
- [x] No user-facing string is added outside the dictionaries.
- [x] No hardcoded user-facing string; new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [x] The surface is usable at phone, tablet and desktop widths and by keyboard where interactive.
- [x] Changed files lint clean; `make test-web` green for the affected specs.
- [x] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; upload a video and confirm the finalize request carries the duration and the playlist shows it.
2. Upload a PDF and confirm no duration is sent.
3. Simulate an unreadable video in the component test and confirm the upload completes.
4. `make test-web` and `make lint`; run `check-i18n-coverage.js`.
5. `git diff --stat` confirms only scope-guardrail files changed.
