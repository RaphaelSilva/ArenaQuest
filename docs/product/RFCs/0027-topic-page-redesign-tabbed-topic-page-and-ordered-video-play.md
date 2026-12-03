# RFC 0027: Topic page redesign: tabbed topic page and ordered video playlist

**Date:** 2026-12-03
**Status:** Draft
**Author:** raphaelsilva
**Affected:**
- `apps/web/src/app/(protected)/catalog/[id]/layout.tsx` (new — the topic shell: breadcrumb, compact header, tab bar, the discussion below the active tab; loads the topic once for every tab)
- `apps/web/src/app/(protected)/catalog/[id]/page.tsx` (becomes the *Aula* tab: player, playlist, materials, text, subtopics)
- `apps/web/src/app/(protected)/catalog/[id]/notes/page.tsx` (new — the *Notas* tab, wrapping `NotesPanel`)
- `apps/web/src/app/(protected)/catalog/[id]/submissions/page.tsx`, `[sid]/page.tsx` (same addresses, now rendered inside the shell as the *Demonstrações* tab)
- `apps/web/src/context/topic-page-context.tsx` (new — the topic, its trail and the progress map, shared by the shell and the tabs)
- `apps/web/src/components/catalog/TopicHeader.tsx` (compact variant: avatar, title, one meta line)
- `apps/web/src/components/catalog/TopicTabs.tsx` (new — the tab bar as route links)
- `apps/web/src/components/catalog/MediaList/MediaList.tsx` (split: `VideoPlaylist.tsx` — one player plus an ordered list — and `MaterialsList.tsx` for non-video media)
- `apps/web/src/components/catalog/ContentSection.tsx` (clamped text with *Ler mais*)
- `apps/web/src/components/catalog/submissions/SubmissionsPage.tsx` (drops its own breadcrumb and page title; *Mine* / *Class* / *All* become a segmented control), `SubmissionsButton.tsx` (removed — its count moves to the tab label)
- `apps/web/src/components/catalog/Discussion.tsx` (rendered by the shell; shows its comment count in the heading)
- `apps/web/src/components/admin/MediaList.tsx` (edit a media title, reorder by drag or by move up / move down)
- `apps/web/src/lib/topics-api.ts` (`updateMedia`, `reorderMedia`; `Media` gains `title`, `sortOrder`, `durationSeconds`)
- `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts` (tab labels, playlist and materials strings, identical keys)
- `apps/api/migrations/00NN_add_media_title_and_order.sql` (new — `title`, `sort_order`, `duration_seconds` on `media`; the number is confirmed when the migration is written, since RFC 0023 and M30 may land first)
- `packages/shared/types/entities.ts` (`Entities.Content.Media` gains the three fields)
- `packages/shared/ports/i-media-repository.ts` (`update`, `reorder`; `CreateMediaInput.durationSeconds`)
- `apps/api/src/adapters/db/d1-media-repository.ts` (ordering, `update`, `reorder`, append position on create and on move)
- `apps/api/src/controllers/admin-media.controller.ts`, `apps/api/src/routes/admin/topics.ts` (`PATCH …/media/{mediaId}`, `POST …/media/reorder`, optional `durationSeconds` on finalize)
- `apps/api/src/openapi/components/entities.ts` (the `Media` schema)
- `scripts/demo/dataset/base.json` (optional — titles on the demo media, RFC 0021)

---

## Summary

Turn the catalog topic page from one long column of nine blocks into a **compact header with three
tabs — *Aula*, *Notas*, *Demonstrações* — and the discussion below whichever tab is open**. *Aula*
holds one video player with an ordered playlist under it (beside it on desktop), the other materials
and the topic text; *Demonstrações* is today's separate page folded in at its current address and
loaded only when opened. Because a topic routinely carries several videos of the same thing, media
gains a **title and an admin-controlled order**, the two things a playlist needs and a media record
does not have. The most important consequence: on a phone the lesson video is on the first screen,
and no view of a topic is longer than its own content.

## Motivation

The product owner, 2026-11-27, in substance: *the way we show topics is too long; on mobile the
student scrolls a great deal just to understand what is there, and even on desktop the scroll is
large.* The header reads well; everything after it does not.

The page renders the same blocks in the same order for every topic
(`apps/web/src/app/(protected)/catalog/[id]/page.tsx:100-226`): breadcrumb, header, demonstrations
button, progress bar, badges, text, media, discussion, notes, subtopics.

| Case today | What the student meets | Covered by this RFC? |
|---|---|---|
| Leaf topic, opened to watch the technique | The video is on the second screen, behind a collapsed accordion row labelled with a file name | Yes — player first, in *Aula* |
| Topic with four videos of one form (front, side, slow, variation) | Four rows named `…_v2.mp4`, newest upload first; each opens its own player in its own row | Yes — one player, an ordered and titled playlist |
| Leaf topic | A progress bar that is always 0 %, because progress is computed from subtopics only (`page.tsx:94-98`) | Yes — the bar shows only where it means something |
| Any topic | The student's own badges strip, repeated on every topic page (`page.tsx:137`) | Yes — removed from this page (see Open Questions) |
| Topic with no text, or no media, or no subtopics | A full titled section holding only an empty state, one per missing thing | Yes — a missing part renders nothing |
| Branch topic, opened to pick a subtopic | Subtopics are the last block, under the discussion and the notes | Yes — subtopics lead |
| Student wants the class demonstrations | A button that leaves the page; back again to return to the lesson | Yes — a tab on the same page |
| Student wants to read what others asked | The discussion sits under text and media of any length | Partly — it is below the active tab, which is now short |

## Goals & Non-Goals

**Goals**
- A leaf topic opens with its video player inside the first phone screen (390 × 844).
- Three tabs in a fixed order — *Aula*, *Notas*, *Demonstrações* — each with its own address, so a
  link, a reload and the Back button all land on the right tab.
- The discussion is not a tab: it is always on the page, below the active tab.
- A topic's videos play in **one** player, chosen from a list the admin has titled and ordered.
- *Demonstrações* keeps `/catalog/{id}/submissions` and `/catalog/{id}/submissions/{sid}`; no
  existing link breaks, and its data is requested only when the tab is opened.
- Nothing empty is rendered: no empty section, no always-zero progress bar.
- No change to who may read or write anything. Every gate stays where it is.

**Non-Goals**
- **Video thumbnails.** The playlist shows a numbered tile. Capturing a frame at upload needs a second
  stored object per video and its own lifecycle; deferred (Alternatives §7).
- **Read / watched marks per media.** That is RFC 0023 (Draft). The playlist row is where its tick
  will live; this RFC leaves room for it and adds none of it.
- **Changing the discussion, notes or submissions features themselves** — their rules, routes and
  moderation are untouched (RFCs 0016, 0020). Only where they are placed changes.
- **The catalog index and the sidebar tree.** Only the topic page.
- **Titles and order from the bulk importer or `aq-mcp`.** Imported media keeps the file name as its
  title and upload order as its position; an admin adjusts them in the backoffice. Extending the
  `arenaquest` README fence is a backlog item.
- **Server-side transcoding or duration probing.** Duration is read in the browser at upload.

## Current State (for reference)

- **The page** is a single client component that fetches the topic, the whole topic list, the
  progress list and the badges, then renders every block unconditionally
  (`catalog/[id]/page.tsx:53-75`, `:100-226`). Width is capped at 900 px in one column at every
  breakpoint.
- **Discussion and notes** render only when `topic.parentId !== null` (`page.tsx:183-190`); a root
  topic has neither.
- **Media** is rendered by `MediaList.tsx`: an accordion, one row per media showing `originalName`
  and the size, **re-sorted newest first in the browser** (`MediaList.tsx:55-57`) although the
  repository returns `ORDER BY created_at ASC` (`d1-media-repository.ts:59`). Expanding a row mounts
  that row's own `VideoStage`; collapsing unmounts it. The *watched* report fires at 90 % or `ended`,
  once per video per page view (`VideoStage.tsx:6`, `MediaList.tsx:47-76`), and expanding a row or
  interacting with a player calls `topics.visit`.
- **A media record** has `id`, `topicNodeId`, `url`, `type`, `storageKey`, `sizeBytes`,
  `originalName`, `uploadedById`, `status`, `createdAt`, `updatedAt`
  (`packages/shared/types/entities.ts:308-321`, migration `0006_create_media.sql`). There is no
  title, no position, no duration and no poster.
- **Admin media routes** are list, presign, finalize, delete and move
  (`apps/api/src/routes/admin/topics.ts:314-432`), under the umbrella guard that admits `admin` and
  `content_creator` (`routes/admin/index.ts:28`). There is no route that edits a media record.
- **Demonstrations** live on their own page, `/catalog/{id}/submissions`, with its own breadcrumb,
  title, quota line and a tab bar — *Mine* / *Class* for students, *All* / *Mine* for staff — driven
  by `?tab=` (`SubmissionsPage.tsx:23-37`, `:104-116`); `/catalog/{id}/submissions/{sid}` opens the
  viewer on one submission. The class list is cursor-paginated with a *load more* control
  (`ClassTab.tsx:21-29`). The topic page carries only `SubmissionsButton`, which already fetches the
  summary and shows the counts.

## Proposed Design

A live mockup of the layout below, on phone and desktop, was reviewed and approved by the product
owner on 2026-12-03 (linked under References).

### 1. Page anatomy

```
Breadcrumb
Header            avatar · title · one meta line ("8th Kyu · 4 vídeos")
Tab bar           Aula · Notas · Demonstrações (5)          ← sticky under the app bar
Active tab
────────────────
Discussão · 3     ← always, below the active tab
```

- **Header.** The three stat tiles collapse into one meta line. The progress bar renders only when
  the topic has subtopics, inside the subtopics block it describes. The badges strip leaves this
  page.
- **Tab bar.** Three entries at most, always in this order. With three tabs the full labels fit a
  390 px screen, so no abbreviation and no sideways scrolling. *Demonstrações* shows the count the
  summary already returns (`mine + class` for a student, the topic total for staff).
- **Discussion.** Rendered by the shell under every tab, with its comment count in the heading. It
  keeps today's condition (`parentId !== null`).

### 2. Which topic gets which tab

| Tab | Shown when | Default when |
|---|---|---|
| *Aula* | Always | Always |
| *Notas* | `parentId !== null` (today's condition for notes) | — |
| *Demonstrações* | Always (today's condition for the button) | — |

A topic with no *Notas* tab and nothing in *Demonstrações* still shows the bar, so the page does not
change shape between topics.

**Branch topics** (a topic with children) keep the same tabs. Inside *Aula* the order flips: the
subtopics list — with its progress bar — comes first, then the player and playlist if the branch has
videos, then the text. A leaf has no subtopics block at all.

### 3. Tabs are routes

Each tab is a nested route under one shared layout:

| Address | Tab |
|---|---|
| `/catalog/{id}` | *Aula* |
| `/catalog/{id}/notes` | *Notas* |
| `/catalog/{id}/submissions`, `…/submissions?tab=mine\|class\|all` | *Demonstrações* |
| `/catalog/{id}/submissions/{sid}` | *Demonstrações*, viewer open on that submission |

- `catalog/[id]/layout.tsx` renders the breadcrumb, header, tab bar and discussion, and holds the
  topic in `TopicPageContext` so switching tabs refetches nothing and the header does not flicker.
- The tab bar is a `<nav>` of links with `aria-current="page"` on the active one, not an ARIA
  `tablist`: these are addresses, and link semantics are what a screen reader and the Back button
  already understand. Navigation uses `scroll: false` so the page does not jump.
- **Lazy by construction.** Each tab is its own route segment, so the submissions code and its
  requests are loaded when that address is first visited, and the notes likewise. Only the summary
  (one small request, already made today for the button) is fetched up front, for the count.
- `?tab=` stays reserved for the demonstrations' own *Mine* / *Class* / *All*, exactly as today, so
  every stored or shared link keeps its meaning.

### 4. The *Aula* tab

Leaf order: **player → playlist → materials → text**.

- **One player, one playlist.** `VideoPlaylist` mounts a single `VideoStage` and a list of the
  topic's `ready` videos in `sortOrder`. Choosing a row swaps the player's source; the first row is
  selected on load, but nothing plays until the student presses play. A row shows a numbered tile,
  the title, and the duration when known. With a single video the list is not rendered.
- **Reporting is unchanged in meaning.** `topics.visit` fires on the first interaction with the
  player or a row; *watched* fires at 90 % or `ended`, once per video per page view, keyed by media
  id as today — `VideoStage` already resets on a new `url`.
- **Materials.** PDFs, audio and anything else keep today's expandable rows, under their own
  heading, in `sortOrder`. The heading is omitted when there are none.
- **Text.** Clamped to roughly six lines with *Ler mais* when longer; rendered in full when short.
  Omitted when empty.
- **Empty lesson.** A topic with no text and no media shows one empty state, once.
- **Desktop (≥ 1024 px).** The shell widens from 900 px to about 1160 px. The player, materials and
  text take the left column and the playlist the right, as a sticky list. Below that width the
  playlist stacks under the player.

### 5. The *Notas* and *Demonstrações* tabs

- **Notas** is `NotesPanel` unchanged, on its own address.
- **Demonstrações** is `SubmissionsPage` without its breadcrumb and page title, which the shell now
  provides. Its tab bar becomes a **segmented control** with the same three values and the same
  `?tab=` behaviour, so there is never a tab bar inside a tab bar. The quota line, the upload
  control, the cards, the viewer and the direct link behave as they do today. Staff still land on
  *All*. Its not-found state stays the shell's not-found state: the summary shares the catalog gate.

### 6. Media title and order

**Schema** — one migration on `media`:

```sql
ALTER TABLE media ADD COLUMN title TEXT;                         -- NULL = fall back to the file name
ALTER TABLE media ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE media ADD COLUMN duration_seconds INTEGER;           -- NULL = unknown

-- Backfill: today's API order (oldest first) becomes the explicit order.
UPDATE media SET sort_order = (
  SELECT COUNT(*) FROM media AS m2
  WHERE m2.topic_node_id = media.topic_node_id
    AND (m2.created_at < media.created_at
         OR (m2.created_at = media.created_at AND m2.id < media.id))
);

CREATE INDEX IF NOT EXISTS idx_media_topic_order ON media (topic_node_id, sort_order);
```

**Ordering.** `listByTopic` returns `ORDER BY sort_order ASC, created_at ASC, id ASC`, and the web
stops re-sorting. The tie-breakers make the order total even when two rows share a position.

**Position on write.**
- *Create* appends: `sort_order = COALESCE(MAX(sort_order), -1) + 1` for the topic. This is the same
  non-transactional `MAX` the topic tree uses; two concurrent uploads (the importer runs three at a
  time) can share a position, and the tie-breakers then order them by upload time. A shared position
  is harmless and disappears at the next reorder.
- *Move to another topic* appends at the end of the target.
- *Delete* leaves a gap; gaps are never read as meaning anything.

**HTTP surface** — two routes beside the existing media routes, under the same umbrella guard
(`admin`, `content_creator`); no new role rule:

```
PATCH /v1/admin/topics/{topicId}/media/{mediaId}
  { "title": string | null }            // trimmed, 1–120 chars; null clears it
  → 200 Media · 404 when the media is not on that topic

POST  /v1/admin/topics/{topicId}/media/reorder
  { "orderedIds": string[] }            // every ready media id of the topic, exactly once
  → 200 Media[] in the new order
  → 400 when the set differs from the topic's current media (stale list)
```

`reorder` writes positions `0..n-1` in one `db.batch`, so a topic is never left half-ordered. A
`400` on a stale list makes the backoffice reload and retry rather than silently dropping a file
uploaded meanwhile. Both bodies are validated with strict Zod schemas through `@ValidateBody`.

**Finalize** accepts an optional `durationSeconds` (integer, 1–86 400), stored as given. It is a
display hint read from the file in the uploader's browser; nothing depends on it being true.

**Display title.** `title`, or — when null — `originalName` with its extension removed and `_` / `-`
turned into spaces. Computed in one shared helper so the catalog and the backoffice agree.

**Backoffice.** `components/admin/MediaList.tsx` gains an inline title field per row and reordering
by drag, with *move up* / *move down* buttons for keyboard and touch. The uploader reads the duration
from a detached `<video>` element (`loadedmetadata`) before finalize; a file whose metadata cannot
be read uploads normally with no duration.

**API compatibility.** The `Media` response only gains fields. The importer, `aq-mcp` and the demo
seed keep working unchanged; the seed may set titles so the demo shows a real playlist.

## Alternatives Considered

1. **Trim the single scroll (no tabs).** Remove the empty blocks, the zero bar and the badges, put
   the video first, and keep one column. Cheapest, and its cuts are all kept here — but with a
   playlist the discussion and notes end up further down than today. Rejected as the whole answer;
   adopted as Phase 1's first step.
2. **Pinned player with bottom sheets.** The player stays fixed while the rest scrolls; discussion
   and the note open as sheets over the lower part of the screen. Best for writing a note while
   watching, and the most frontend work. Deferred, not rejected: it can replace the *Notas* address
   later without touching the tab model.
3. **Desktop side panel for discussion and notes.** Lesson left, a sticky panel right. Solves desktop
   only and needs a second layout for phones. Rejected in favour of one structure at both sizes.
4. **Discussion as a fourth tab.** Reviewed in the mockup. It reduces the community to a counter —
   a hidden discussion gets fewer posts — and four labels do not fit a phone. Rejected by the product
   owner: the discussion sits below the tabs.
5. **Demonstrations stay a separate page.** No work, but the student leaves the lesson to see them.
   Rejected: the address is kept, the page becomes a tab.
6. **Tabs as client state or a query parameter.** One route, a `?view=` value. It collides with the
   `?tab=` the demonstrations already own, would need redirects for the two existing addresses, and
   loads every tab's code up front. Rejected in favour of nested routes.
7. **Thumbnails captured at upload.** A frame drawn to a canvas in the uploader and stored as a second
   object. It adds a second presign per video, an orphan to clean when the video is deleted, and
   nothing for media already uploaded. Deferred to a backlog item; the numbered tile ships first.
8. **Derive the order and the name from the file name.** No schema change. It makes the upload's
   file name part of the product — renaming means re-uploading — and cannot express an order the
   names do not already sort into. Rejected; the file name is only the fallback title.

## Implementation Plan

About **8 dev days**, in four phases that each ship on their own. Phases 1 and 2 need no API change.

### Phase 1 — Tab shell (~3 days, web only)
Shared layout and `TopicPageContext`; compact header; `TopicTabs`; *Aula*, *Notas* and
*Demonstrações* as nested routes; `SubmissionsPage` inside the shell with a segmented control;
discussion below the tabs; subtopics first on branch topics; empty sections removed; dictionary
keys in both languages.

### Phase 2 — Playlist on today's data (~1.5 days, web only)
`VideoPlaylist` and `MaterialsList` replace the accordion; the list uses the API's own order and the
file-name fallback title; two-column *Aula* on desktop; text clamp.

### Phase 3 — Title and order (~2.5 days, API then web)
Migration, entity, port, repository, the two routes, OpenAPI; then the backoffice title field and
reordering, and the catalog reading `title` and `sortOrder`.

### Phase 4 — Duration (~1 day, API then web)
`durationSeconds` on finalize; the uploader reads it; the playlist shows it.

## Tradeoffs & Risks

| Risk | Mitigation |
|---|---|
| Opening *Notas* hides the video the student is taking notes on | Accepted for this RFC. The note keeps its own address, so Alternative 2 can later place it beside the player without changing the tabs |
| Under *Demonstrações* the discussion sits below the list | The class list is cursor-paginated behind *load more*, so the first page bounds the distance. See Open Questions for capping it further |
| A tab hides content some students never open | The count on *Demonstrações* and the always-visible discussion keep the community on the page; notes are the student's own |
| RFC 0023 (Draft) edits the same `MediaList.tsx` this RFC splits | Whichever lands second adapts. The playlist row and the materials row are the two places its tick goes; noted in both RFCs' references |
| Existing links to `/catalog/{id}/submissions[/{sid}]` | The addresses are kept, not redirected; a Phase 1 test opens both |
| The layout turns one page fetch into a context shared by three routes | The topic is fetched once in the layout; tabs read the context and fetch only their own data |
| Concurrent uploads share a `sort_order` | Total order through `created_at, id`; cleared by the next reorder |
| `reorder` rejects a list made stale by a concurrent upload | The backoffice reloads the list and keeps the user's pending order where ids still match |
| Old videos have no duration | The row simply omits it; nothing else reads the field |
| The migration number is taken by RFC 0023 or M30 before this lands | Number assigned when the migration is written; `check-migrations` guards the sequence |

## Success Criteria

- **Phase 1.** On a 390 × 844 viewport, a leaf topic shows its tab bar and the top of the lesson
  without scrolling. `/catalog/{id}/notes`, `/catalog/{id}/submissions`,
  `/catalog/{id}/submissions?tab=class` and `/catalog/{id}/submissions/{sid}` each open on the right
  tab after a reload, and Back returns to the previous tab. Opening `/catalog/{id}` issues no request
  to the submissions list or the notes routes. A topic with no text, no media and no subtopics
  renders one empty state. A branch topic shows its subtopics above everything else in *Aula*.
  `check-i18n-coverage` passes with identical keys in both dictionaries.
- **Phase 2.** A topic with four videos mounts exactly one `<video>` element; choosing each row in
  turn and watching it reports *watched* once per media id. The *Aula* tab of the demo topic is at
  most 2.5 phone screens tall before the discussion.
- **Phase 3.** After the migration, every topic's media comes back in the order it had before
  (oldest first). A reorder in the backoffice is the order the catalog shows after a reload. A
  `content_creator` can rename and reorder; a `student` gets `403` on both routes. `reorder` with a
  missing or foreign id answers `400` and changes no row.
- **Phase 4.** A video uploaded through the backoffice shows its duration in the playlist; one
  uploaded by the importer shows none and plays normally.

## Open Questions

Owner for all: product owner.

1. **Header trims.** The mockup dropped the three stat tiles (as tiles), the progress bar on leaf
   topics and the badges strip. The design above assumes all three; confirm, and say whether the
   badges should reappear somewhere else (profile, dashboard) or are already covered there.
2. **Branch topics.** The design keeps the same tabs and puts subtopics first inside *Aula*. The
   alternative is no tab bar at all on a branch with no media. Confirm the uniform version.
3. **Discussion under *Demonstrações*.** Keep it there as designed, or leave the discussion off that
   one tab so the list owns the page?
4. **Thumbnails.** Ship with numbered tiles and open a backlog item, or wait for real frames?
5. **Desktop width.** Widening the topic page to about 1160 px makes it wider than the rest of the
   catalog. Acceptable, or keep 900 px and stack the playlist under the player everywhere?

### Resolved Decisions

| Date | Decision | Decider |
|---|---|---|
| 2026-12-03 | Tabs, not a trimmed scroll or sheets (Alternatives 1–3) | Product owner |
| 2026-12-03 | Tab order is *Aula*, *Notas*, *Demonstrações* | Product owner |
| 2026-12-03 | The discussion is not a tab; it sits below all tabs | Product owner |
| 2026-12-03 | *Demonstrações* becomes a tab and loads when opened | Product owner |
| 2026-12-03 | A topic's videos are shown as a list, one player | Product owner |

## References

- Approved mockup (live, phone and desktop): https://claude.ai/artifact/HgEzk1v2zni8cnsYk9TqRQ
- Relevant code: `apps/web/src/app/(protected)/catalog/[id]/page.tsx:100-226`,
  `apps/web/src/components/catalog/MediaList/MediaList.tsx:44-76`,
  `apps/web/src/components/catalog/MediaList/VideoStage.tsx:6`,
  `apps/web/src/components/catalog/submissions/SubmissionsPage.tsx:23-116`,
  `apps/api/src/routes/admin/topics.ts:314-432`,
  `apps/api/src/adapters/db/d1-media-repository.ts:46-59`,
  `packages/shared/types/entities.ts:308-321`, `apps/api/migrations/0006_create_media.sql`
- Related RFCs: RFC 0016 (student notes — the *Notas* tab's content), RFC 0020 (student submissions —
  the *Demonstrações* tab's content and addresses), RFC 0023 (media acknowledgment — will add its
  tick to the playlist and materials rows), RFC 0021 (demo seed — optional media titles)
