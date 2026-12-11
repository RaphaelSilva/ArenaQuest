# Task 04 — Frontend: Fluid widths and text clamp (Phase 2)

**Status:** ✅ Done
**Milestone:** [32 — Topic page redesign: tabs and video playlist](./milestone.md)
**RFC:** [RFC 0028](../../RFCs/0028-topic-page-redesign-tabbed-topic-page-and-ordered-video-play.md)
**Team:** Frontend Web
**Depends On:** [Task 03](./03-video-playlist-and-materials-list.task.md)

## Summary

Make the topic page hold from a phone to a very wide monitor, and stop long text from pushing the rest down. The shell's fixed 900 px cap becomes fluid, following the three width bands of RFC 0028 §6: one column under 1024 px; from 1024 px the *Aula* tab puts the playlist beside the player as a sticky column; from 1536 px the shell stops growing at 1440 px. The player is bounded by the viewport's height as well as its width, running text keeps a readable measure, and the topic text is clamped behind *Ler mais* when long.

## Dependencies

- [Task 03](./03-video-playlist-and-materials-list.task.md) — the player and playlist this lays out.
- [Task 01](./01-topic-shell-tab-routes-and-discussion-block.task.md) and [Task 02](./02-demonstrations-tab-inside-the-topic-shell.task.md) — the shell and the tabs whose widths change.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/app/(protected)/catalog/[id]/layout.tsx`, `apps/web/src/app/(protected)/catalog/[id]/page.tsx`, `apps/web/src/app/(protected)/catalog/[id]/subtopics/page.tsx`, `apps/web/src/app/(protected)/catalog/[id]/notes/page.tsx`.
  - `apps/web/src/components/catalog/ContentSection.tsx`, `MainPaneSkeleton.tsx`, `TopicTabs.tsx`, `Discussion.tsx` (width only).
  - `apps/web/src/components/catalog/MediaList/VideoPlaylist.tsx` (layout only).
  - `apps/web/src/components/catalog/submissions/{SubmissionsPage,MineTab,ClassTab,AllTab}.tsx` (container width and grid column classes only).
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts` (*Ler mais* / *Ler menos*).
  - Component tests for the clamp.
- **Width, not device.** Breakpoints follow available width; a tablet in landscape gets the two-column layout.
- **No horizontal page scroll at any width.** Only the tab bar may scroll sideways, inside itself.
- **Layout only.** No behaviour of the playlist, the submissions tabs or the discussion changes in this task.
- **App Router conventions.** The catalog topic routes are client components on the edge runtime today; keep them so. Add no server data fetching.
- **i18n.** No hardcoded user-facing strings under `apps/web/src/{app,components,hooks}/**`. Every label reads from the dictionary; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` must pass.
- **Cloud-agnostic.** No provider SDK; the UI calls the existing clients, which target `NEXT_PUBLIC_API_URL`.
- **No rule changes.** Who may read or write notes, comments, submissions and media is decided by the API and is not touched here.

## Scope

In:
- The fluid shell: full width with gutters under 1024 px, up to 1200 px from 1024 px, capped at 1440 px from 1536 px, centred.
- *Aula* in two columns from 1024 px: the lesson, and the playlist as a sticky column (340 px, 380 px from 1536 px); stacked below that width.
- The player keeps 16:9 and never exceeds about 70 % of the viewport height.
- *Subtópicos* and *Demonstrações* grids gain columns with width (two to three from 1024 px, three to four from 1536 px).
- *Notas*, the discussion and running text are capped to a readable width inside the wider shell.
- The topic text is clamped to about six lines with *Ler mais* / *Ler menos* when longer, and rendered in full when short; the control is a real button whose expanded state is exposed.
- The loading skeleton follows the new widths.

Out:
- The header's content and the catalog index page.
- Any other page of the application.

## Acceptance Criteria

- [x] At 390, 820, 1180, 1440 and 2560 px wide the page has no horizontal scroll and the player is fully inside the viewport height.
- [x] The playlist is beside the player from 1024 px and below it under that; it stays in view while the lesson column scrolls.
- [x] The shell is never wider than 1440 px.
- [x] A long topic text shows about six lines and *Ler mais*; expanding and collapsing works by keyboard; a short text shows no control.
- [x] No hardcoded user-facing string; new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [x] The surface is usable at phone, tablet and desktop widths and by keyboard where interactive.
- [x] Changed files lint clean; `make test-web` green for the affected specs.
- [x] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; check the five widths above on a leaf with several videos, on a container topic and on the *Demonstrações* tab.
2. Resize a short, wide window and confirm the player and its controls stay on screen.
3. Use the `qa` skill's screenshot runner for desktop and phone if a visual record is wanted.
4. `make test-web` and `make lint`; run `check-i18n-coverage.js`.
5. `git diff --stat` confirms only scope-guardrail files changed.
