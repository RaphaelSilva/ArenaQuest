# Task 01 — Frontend: Topic shell, tab routes and discussion block (Phase 1)

**Status:** ✅ Done
**Milestone:** [32 — Topic page redesign: tabs and video playlist](./milestone.md)
**RFC:** [RFC 0028](../../RFCs/0028-topic-page-redesign-tabbed-topic-page-and-ordered-video-play.md)
**Team:** Frontend Web

## Summary

Give the catalog topic page its new skeleton. A shared layout for `/catalog/{id}` renders the breadcrumb, **today's header unchanged** (title, stat tiles, progress bar, badges), a tab bar, the active tab, and — as a separate sibling block below the tab block — the discussion. The tabs are nested routes: *Aula* at `/catalog/{id}`, *Notas* at `/catalog/{id}/notes`, *Subtópicos* at `/catalog/{id}/subtopics`, and a *Demonstrações* entry that links to the existing `/catalog/{id}/submissions` address (re-homed by Task 02). The topic, its trail and the progress map are loaded once by the layout and shared through a context, so switching tabs refetches nothing. In this task *Aula* still shows the existing text and media components; the playlist arrives in Task 03. The demonstrations button is removed from the page; the tab replaces it. Tab labels are plain words with no counters.

## Dependencies

- None — this is the first task. It consumes only existing clients: `client.topics.getById`, `list`, `listProgress` and `client.account.getBadges`.
- Existing components reused as they are: `TopicHeader`, `BadgesStrip`, `CatalogBreadcrumb`, `ContentSection`, `MediaList`, `NotesPanel`, `SubtopicCard`, `Discussion`, `MainPaneSkeleton`.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/app/(protected)/catalog/[id]/layout.tsx` (new), `apps/web/src/app/(protected)/catalog/[id]/page.tsx`, `apps/web/src/app/(protected)/catalog/[id]/notes/page.tsx` (new), `apps/web/src/app/(protected)/catalog/[id]/subtopics/page.tsx` (new).
  - `apps/web/src/context/topic-page-context.tsx` (new).
  - `apps/web/src/components/catalog/TopicTabs.tsx` (new), `apps/web/src/components/catalog/Discussion.tsx` (count in the heading only).
  - `apps/web/src/components/catalog/submissions/SubmissionsButton.tsx` and its test (deleted).
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts`.
  - Component tests beside the files above.
- **The header is not redesigned.** The stat tiles, the progress bar and the badges strip keep their current markup and conditions (RFC 0028 *Deferred*).
- **Tabs are links, not an ARIA tablist.** A `<nav>` of route links with `aria-current="page"` on the active one; tab navigation does not scroll the page to the top.
- **The discussion block must not remount on a tab change.** It lives in the layout, outside the route segment that changes.
- **App Router conventions.** The catalog topic routes are client components on the edge runtime today; keep them so. Add no server data fetching.
- **i18n.** No hardcoded user-facing strings under `apps/web/src/{app,components,hooks}/**`. Every label reads from the dictionary; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` must pass.
- **Cloud-agnostic.** No provider SDK; the UI calls the existing clients, which target `NEXT_PUBLIC_API_URL`.
- **No rule changes.** Who may read or write notes, comments, submissions and media is decided by the API and is not touched here.

## Scope

In:
- The shared layout and the context that holds the topic, trail, progress map and badges, including the loading and not-found states the page has today.
- The tab bar with the visibility rules of RFC 0028 §2: *Aula* when the topic has text or a ready media or has no subtopics; *Notas* when the topic is not a root; *Demonstrações* always; *Subtópicos* last and only when the topic has subtopics.
- `/catalog/{id}` renders the topic's first available tab in place — *Subtópicos* on a topic with subtopics and no text and no media — with no redirect.
- Tab labels are plain words with no counters; the topic page no longer requests the submissions summary.
- Tabs are at least 44 px tall and inactive labels use `--aq-text2` (the darker `--aq-text3` is below AA contrast at this size).
- The tab bar stays reachable while scrolling (sticky) and scrolls sideways, keeping the active tab in view, when the labels do not fit.
- *Aula* renders the existing text and media components, each omitted when empty; a leaf with neither shows a single empty state.
- *Notas* renders `NotesPanel`; *Subtópicos* renders the `SubtopicCard` grid with each card's status and has no empty state.
- The discussion block below the tab block, with its comment count in the heading, under every tab, keeping today's root-topic condition.
- Dictionary keys for the tab labels and the combined empty state, in both languages.
- Component tests: tab visibility for a leaf, a mixed topic and a container topic; the first-tab rule; the composer's text surviving a tab change.

Out:
- The demonstrations page's own header and inner tabs — Task 02. Until then that page renders inside the shell with its own breadcrumb and title; both tasks land in the same candidate.
- The playlist, the materials list and the text clamp — Tasks 03 and 04.
- Widths: the 900 px cap stays in this task — Task 04.
- Any change to the header's content, and any backend change.

## Acceptance Criteria

- [x] A leaf topic shows *Aula*, *Notas* and *Demonstrações* and no *Subtópicos*; a topic with subtopics shows *Subtópicos* as its last tab; a topic with subtopics and no text and no media has no *Aula* tab and opens on *Subtópicos*.
- [x] `/catalog/{id}/notes` and `/catalog/{id}/subtopics` open on their tab after a reload, and Back returns to the previous tab.
- [x] Opening `/catalog/{id}` issues no request to the notes routes the submissions summary or the submissions list.
- [x] All four tab labels fit a 360 px wide screen without scrolling the bar, and each tab is at least 44 px tall.
- [x] Text typed in the discussion composer is still there after switching tabs, and the composer is present under every tab.
- [x] A root topic shows neither *Notas* nor the discussion, as today.
- [x] No section is rendered with only an empty state inside, and the demonstrations button is gone from the page.
- [x] No hardcoded user-facing string; new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [x] The surface is usable at phone, tablet and desktop widths and by keyboard where interactive.
- [x] Changed files lint clean; `make test-web` green for the affected specs.
- [x] No diff outside the scope guardrail.

## Verification Plan

1. `make dev` and open a leaf, a topic with subtopics and media, and a container topic; confirm the tab set and the default tab of each.
2. Type in the composer, switch tabs, and confirm the text is kept. Reload on `/notes` and `/subtopics`.
3. With the network panel open, confirm `/catalog/{id}` requests neither notes nor the submissions list.
4. Toggle `NEXT_PUBLIC_LANGUAGE` between `pt` and `en`; confirm the tab labels translate.
5. `make test-web` and `make lint`; run `check-i18n-coverage.js`.
6. `git diff --stat` confirms only scope-guardrail files changed.
