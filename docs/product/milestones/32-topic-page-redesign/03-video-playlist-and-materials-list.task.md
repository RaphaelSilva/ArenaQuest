# Task 03 — Frontend: Video playlist and materials list (Phase 2)

**Status:** ✅ Done
**Milestone:** [32 — Topic page redesign: tabs and video playlist](./milestone.md)
**RFC:** [RFC 0028](../../RFCs/0028-topic-page-redesign-tabbed-topic-page-and-ordered-video-play.md)
**Team:** Frontend Web
**Depends On:** [Task 01](./01-topic-shell-tab-routes-and-discussion-block.task.md)

## Summary

Replace the media accordion in the *Aula* tab with one video player and a playlist. All of a topic's ready videos play in a single player; a list under it lets the student choose which one, and the other media (PDF, audio, anything else) move to a *Materials* list that keeps today's expandable rows. *Aula* is ordered player, playlist, materials, text. The list uses the order the API already returns (oldest first) and, until media has a real title, a display title derived from the file name. Visit and watched reporting keep their current meaning.

## Dependencies

- [Task 01](./01-topic-shell-tab-routes-and-discussion-block.task.md) — the *Aula* route this renders in.
- Existing `VideoStage`, `AudioStage`, `PdfStage`, and the `onVisitTopic` / `onVideoWatched` callbacks wired to `client.topics.visit` and `client.topics.markVideoWatched`.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/components/catalog/MediaList/**` (new `VideoPlaylist.tsx`, `MaterialsList.tsx`; `MediaList.tsx` removed or reduced to a composition of the two) and its tests.
  - `apps/web/src/app/(protected)/catalog/[id]/page.tsx` (the *Aula* tab's composition).
  - `apps/web/src/lib/media-display.ts` (new — the display-title helper).
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts`.
- **Exactly one `<video>` element** is mounted for a topic, whatever the number of videos.
- **No autoplay.** The first video is selected on load; nothing plays until the student presses play.
- **Reporting is unchanged in meaning.** A visit is reported on the first interaction with the player or a row; *watched* at 90 % or at the end, once per video per page view, keyed by media id.
- **Room for RFC 0023.** A playlist row and a materials row each leave a place for a future acknowledgment mark; none is added here.
- **App Router conventions.** The catalog topic routes are client components on the edge runtime today; keep them so. Add no server data fetching.
- **i18n.** No hardcoded user-facing strings under `apps/web/src/{app,components,hooks}/**`. Every label reads from the dictionary; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` must pass.
- **Cloud-agnostic.** No provider SDK; the UI calls the existing clients, which target `NEXT_PUBLIC_API_URL`.
- **No rule changes.** Who may read or write notes, comments, submissions and media is decided by the API and is not touched here.

## Scope

In:
- A playlist of the topic's ready videos in the API's order, each row showing a numbered tile and the display title, with the selected row marked, labelled *Reproduzindo* and announced as current; rows are at least 44 px tall and small text uses `--aq-text2`.
- Choosing a row swaps the player's source; the list is not rendered when the topic has a single video.
- A *Materials* list for non-video media with today's expandable rows, under its own heading, omitted when empty.
- The display-title helper: the file name without its extension, with `_` and `-` turned into spaces.
- Stop re-sorting media in the browser; render the order the API returns.
- Dictionary keys for the playlist and materials headings and the row labels.
- Component tests: one video element for four videos; row selection swaps the source; *watched* fires once per media id across selections; a single video renders no list.

Out:
- Reading `title`, `sortOrder` and `durationSeconds` from the API — Task 07.
- The two-column layout on wide screens and the text clamp — Task 04.
- Thumbnails (RFC 0028 *Deferred*) and per-media acknowledgment marks (RFC 0023).

## Acceptance Criteria

- [x] A topic with four videos mounts exactly one `<video>` element and lists four rows in upload order, oldest first.
- [x] Selecting each row in turn and watching it reports *watched* once per media id; replaying a video reports nothing more.
- [x] A topic with one video shows the player and no list; a topic with only a PDF shows the *Materials* list and no player.
- [x] The order within *Aula* is player, playlist, materials, text.
- [x] File names are shown as titles without extension, underscores or hyphens.
- [x] No hardcoded user-facing string; new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [x] The surface is usable at phone, tablet and desktop widths and by keyboard where interactive.
- [x] Changed files lint clean; `make test-web` green for the affected specs.
- [x] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; on a demo topic with several videos select each row, watch one to the end and confirm a single watched request per video in the network panel.
2. Open a topic with one video, one with only a PDF, and one with no media.
3. Toggle the language and confirm the headings translate.
4. `make test-web` and `make lint`; run `check-i18n-coverage.js`.
5. `git diff --stat` confirms only scope-guardrail files changed.
