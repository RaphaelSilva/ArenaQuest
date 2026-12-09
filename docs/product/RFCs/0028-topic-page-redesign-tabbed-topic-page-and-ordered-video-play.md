# RFC 0028: Topic page redesign: tabbed topic page and ordered video playlist

**Date:** 2026-12-03
**Status:** Implemented
**Author:** raphaelsilva
**Affected:**
- `apps/web/src/app/(protected)/catalog/[id]/layout.tsx` (new — the topic shell: breadcrumb, today's header, tab bar, the discussion below the active tab; loads the topic once for every tab)
- `apps/web/src/app/(protected)/catalog/[id]/page.tsx` (becomes the *Aula* tab: player, playlist, materials, text)
- `apps/web/src/app/(protected)/catalog/[id]/notes/page.tsx` (new — the *Notas* tab, wrapping `NotesPanel`)
- `apps/web/src/app/(protected)/catalog/[id]/submissions/page.tsx`, `[sid]/page.tsx` (same addresses, now rendered inside the shell as the *Demonstrações* tab)
- `apps/web/src/app/(protected)/catalog/[id]/subtopics/page.tsx` (new — the *Subtópicos* tab, the `SubtopicCard` grid)
- `apps/web/src/context/topic-page-context.tsx` (new — the topic, its trail and the progress map, shared by the shell and the tabs)
- `apps/web/src/components/catalog/TopicTabs.tsx` (new — the tab bar as route links)
- `apps/web/src/components/catalog/MediaList/MediaList.tsx` (split: `VideoPlaylist.tsx` — one player plus an ordered list — and `MaterialsList.tsx` for non-video media)
- `apps/web/src/components/catalog/ContentSection.tsx` (clamped text with *Ler mais*)
- `apps/web/src/components/catalog/submissions/SubmissionsPage.tsx` (drops its own breadcrumb and page title; *Mine* / *Class* / *All* become a segmented control), `SubmissionsButton.tsx` (removed — the tab replaces it)
- `apps/web/src/components/catalog/Discussion.tsx` (rendered by the shell; shows its comment count in the heading)
- `apps/web/src/components/admin/MediaList.tsx` (edit a media title, reorder by drag or by move up / move down)
- `apps/web/src/lib/topics-api.ts` (`updateMedia`, `reorderMedia`; `Media` gains `title`, `sortOrder`, `durationSeconds`)
- `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts` (tab labels, playlist and materials strings, identical keys)
- `apps/api/migrations/0033_media_title_order_duration.sql` (new — `title`, `sort_order`, `duration_seconds` on `media`)
- `packages/shared/types/entities.ts` (`Entities.Content.Media` gains the three fields)
- `packages/shared/ports/i-media-repository.ts` (`update`, `reorder`; `CreateMediaInput.durationSeconds`)
- `apps/api/src/adapters/db/d1-media-repository.ts` (ordering, `update`, `reorder`, append position on create and on move)
- `apps/api/src/controllers/admin-media.controller.ts`, `apps/api/src/routes/admin/topics.ts` (`PATCH …/media/{mediaId}`, `POST …/media/reorder`, optional `durationSeconds` on finalize)
- `apps/api/src/openapi/components/entities.ts` (the `Media` schema)
- `scripts/demo/dataset/base.json` (optional — titles on the demo media, RFC 0021)

---

## Summary

Turn the body of the catalog topic page from one long column into **a tab block — *Aula*, *Notas*,
*Demonstrações*, and *Subtópicos* when the topic has any — with the discussion as a separate block
below it, present under every tab**. *Aula* holds one video player with an ordered playlist under it
(beside it on wide screens), the other materials and the topic text; *Demonstrações* is today's
separate page folded in at its current address and loaded only when opened. Because a topic routinely
carries several videos of the same thing, media gains a **title and an admin-controlled order**, the
two things a playlist needs and a media record does not have. The most important consequence: no
view of a topic is longer than its own content, and the student can always comment from where they
are. The header above the tabs is not changed here.

## Motivation

The product owner, 2026-11-27, in substance: *the way we show topics is too long; on mobile the
student scrolls a great deal just to understand what is there, and even on desktop the scroll is
large.* The header reads well; everything after it does not.

The page renders the same blocks in the same order for every topic
(`apps/web/src/app/(protected)/catalog/[id]/page.tsx:100-226`): breadcrumb, header, demonstrations
button, progress bar, badges, text, media, discussion, notes, subtopics.

| Case today | What the student meets | Covered by this RFC? |
|---|---|---|
| Leaf topic, opened to watch the technique | The video is behind the text, in a collapsed accordion row labelled with a file name | Yes — the player is the first thing in *Aula* |
| Topic with four videos of one form (front, side, slow, variation) | Four rows named `…_v2.mp4`, newest upload first; each opens its own player in its own row | Yes — one player, an ordered and titled playlist |
| Topic with no text, or no media, or no subtopics | A full titled section holding only an empty state, one per missing thing | Yes — a missing part renders nothing, and a topic without subtopics has no *Subtópicos* tab |
| Branch topic, opened to pick a subtopic | Subtopics are the last block, under the discussion and the notes | Yes — their own tab |
| Topic with both subtopics and media | Both are stacked, the subtopics far below | Yes — two tabs |
| Student wants the class demonstrations | A button that leaves the page; back again to return to the lesson | Yes — a tab on the same page |
| Student writing a note wants to comment, or the reverse | Discussion and notes are two blocks far apart in one scroll | Yes — the discussion and its composer sit under every tab |
| Leaf topic | A progress bar that is always 0 %, the student's own badges on every topic | No — header content is deferred (see *Deferred*) |

## Goals & Non-Goals

**Goals**
- On any topic the tab bar follows the header, and on a topic with video the player is the first
  element under it.
- Tabs in a fixed order — *Aula*, *Notas*, *Demonstrações*, *Subtópicos* — each with its own address,
  so a link, a reload and the Back button all land on the right tab.
- *Subtópicos* is the last tab and exists only when the topic has subtopics.
- The discussion is not a tab. It is its own block below the tab block, with its composer available
  under every tab, *Demonstrações* included.
- A topic's videos play in **one** player, chosen from a list the admin has titled and ordered.
- *Demonstrações* keeps `/catalog/{id}/submissions` and `/catalog/{id}/submissions/{sid}`; no
  existing link breaks, and its data is requested only when the tab is opened.
- The layout holds from a phone to a very wide desktop monitor (§6).
- No empty section is rendered.
- No change to who may read or write anything. Every gate stays where it is.

**Non-Goals**
- **The header's content** — the stat tiles, the progress bar on leaf topics and the badges strip.
  They stay exactly as they are; what to do with them is deferred to another RFC (see *Deferred*).
- **Video thumbnails.** The playlist shows a numbered tile. Real frames are deferred (see
  *Deferred*, and Alternatives §7).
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
- **Subtopics** are the last block, a one- or two-column grid of `SubtopicCard`, with a tall empty
  state when the topic has none (`page.tsx:192-225`).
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

A live mockup of the tab layout, on phone and desktop, was reviewed and approved by the product
owner on 2026-12-03 (linked under References). It was updated the same day to match every decision recorded
below, including the *Subtópicos* tab, today's header and labels without counters.

### 1. Page anatomy

```
Breadcrumb
Header            unchanged: avatar, title, stat tiles, progress bar, badges
┌ Tab block ─────────────────────────────────────────────────┐
│ Tab bar    Aula · Notas · Demonstrações · Subtópicos          │  ← sticky under the app bar
│ Active tab                                                   │
└──────────────────────────────────────────────────────────────┘
┌ Discussion block ──────────────────────────────────────────┐
│ Discussão · 3     composer + comments, under every tab       │
└──────────────────────────────────────────────────────────────┘
```

- **Two independent blocks.** The tab block and the discussion block are siblings in the shell.
  Switching tabs replaces only the active tab's content; the discussion block is never unmounted, so
  a half-written comment survives a tab change, and a student reading a shared note in *Notas* can
  comment without leaving it.
- **Header.** Rendered by the shell exactly as today. The only thing that leaves the area is the
  demonstrations button, which becomes a tab.
- **Tab bar.** Labels are plain words with no counters; without them all four fit a 360 px phone
  (measured in the mockup). Should a set of labels ever not fit, the bar scrolls sideways and keeps
  the active tab in view; it never wraps to a second line. Tabs are at least 44 px tall, and inactive
  labels use `--aq-text2` — `--aq-text3` is below AA contrast for text of this size.
- **Discussion.** Shows its comment count in the heading and keeps today's condition
  (`parentId !== null`).

### 2. Which topic gets which tab

| # | Tab | Shown when |
|---|---|---|
| 1 | *Aula* | The topic has text or at least one `ready` media — or it has no subtopics (so a leaf always has it) |
| 2 | *Notas* | `parentId !== null` (today's condition for notes) |
| 3 | *Demonstrações* | Always (today's condition for the button) |
| 4 | *Subtópicos* | The topic has at least one subtopic |

The page opens on the first tab in this order that the topic has. A leaf opens on *Aula*. A topic
with both lesson content and subtopics opens on *Aula* and offers *Subtópicos* as its last tab. A
topic that is only a container — subtopics, no text, no media — has no *Aula* tab and opens on
*Subtópicos*, so the student never lands on an empty lesson.

### 3. Tabs are routes

Each tab is a nested route under one shared layout:

| Address | Tab |
|---|---|
| `/catalog/{id}` | The topic's first tab (*Aula*; *Subtópicos* on a container topic) |
| `/catalog/{id}/notes` | *Notas* |
| `/catalog/{id}/submissions`, `…/submissions?tab=mine\|class\|all` | *Demonstrações* |
| `/catalog/{id}/submissions/{sid}` | *Demonstrações*, viewer open on that submission |
| `/catalog/{id}/subtopics` | *Subtópicos* |

- `catalog/[id]/layout.tsx` renders the breadcrumb, header, tab bar and discussion, and holds the
  topic in `TopicPageContext` so switching tabs refetches nothing and the header does not flicker.
- `/catalog/{id}` renders the first tab in place rather than redirecting, so every existing link to
  a topic — the sidebar, a subtopic card, a mission step — works unchanged for any kind of topic.
- The tab bar is a `<nav>` of links with `aria-current="page"` on the active one, not an ARIA
  `tablist`: these are addresses, and link semantics are what a screen reader and the Back button
  already understand. Navigation uses `scroll: false` so the page does not jump.
- **Lazy by construction.** Each tab is its own route segment, so the submissions code and its
  requests are loaded when that address is first visited, and the notes likewise. With no counter on the
  label, the submissions summary is no longer requested by the topic page either: it moves into the
  tab.
- `?tab=` stays reserved for the demonstrations' own *Mine* / *Class* / *All*, exactly as today, so
  every stored or shared link keeps its meaning.

### 4. The *Aula* tab

Order: **player → playlist → materials → text**.

- **One player, one playlist.** `VideoPlaylist` mounts a single `VideoStage` and a list of the
  topic's `ready` videos in `sortOrder`. Choosing a row swaps the player's source; the first row is
  selected on load, but nothing plays until the student presses play. A row shows a numbered tile,
  the title, and the duration when known; the current row is labelled *Reproduzindo*. With a single video the list is not rendered.
- **Reporting is unchanged in meaning.** `topics.visit` fires on the first interaction with the
  player or a row; *watched* fires at 90 % or `ended`, once per video per page view, keyed by media
  id as today — `VideoStage` already resets on a new `url`.
- **Materials.** PDFs, audio and anything else keep today's expandable rows, under their own
  heading, in `sortOrder`. The heading is omitted when there are none.
- **Text.** Clamped to roughly six lines with *Ler mais* when longer; rendered in full when short.
  Omitted when empty.
- **Empty lesson.** A leaf with no text and no media shows one empty state, once.

### 5. The *Notas*, *Demonstrações* and *Subtópicos* tabs

- **Notas** is `NotesPanel` unchanged, on its own address.
- **Demonstrações** is `SubmissionsPage` without its breadcrumb and page title, which the shell now
  provides. Its tab bar becomes a **segmented control** with the same three values and the same
  `?tab=` behaviour, so there is never a tab bar inside a tab bar. The quota line, the upload
  control, the cards, the viewer and the direct link behave as they do today. Staff still land on
  *All*. Its not-found state stays the shell's not-found state: the summary shares the catalog gate.
- **Subtópicos** is today's `SubtopicCard` grid with each card's progress status, moved to its own
  address. There is no empty state: the tab does not exist without subtopics.

### 6. Widths: phone, tablet, desktop, very wide

A tablet in landscape is about as wide as a laptop, and some desktops are far wider, so the layout is
defined by available width, never by device type. The shell replaces the fixed 900 px cap with a
fluid one.

| Available width | Shell | *Aula* | *Subtópicos* / *Demonstrações* grids | *Notas*, discussion |
|---|---|---|---|---|
| < 1024 px (phones, tablet portrait) | Full width, 16–24 px gutters | One column; playlist under the player | 1 column (2 from 640 px) | Full width |
| 1024–1535 px (tablet landscape, laptops) | Up to 1200 px, centred | Two columns: lesson, and a 340 px sticky playlist | 2–3 columns | Capped at 760 px |
| ≥ 1536 px (large and ultra-wide monitors) | Capped at 1440 px, centred | Same two columns; playlist 380 px | 3–4 columns | Capped at 760 px |

Three rules keep the very wide case sane:
- **The shell stops growing at 1440 px.** Beyond that the margins grow, not the content.
- **The player is bounded by height as well as width** (`max-height` of about 70 % of the viewport,
  keeping 16:9), so on a short, wide window the video and its controls are always fully on screen.
- **Running text keeps a readable measure** (about 72 characters) whatever the column width.

### 7. Media title and order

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

1. **Trim the single scroll (no tabs).** Remove the empty blocks, put the video first, and keep one
   column. Cheapest — but with a playlist the discussion and notes end up further down than today.
   Rejected as the whole answer; its "render nothing when empty" rule is kept.
2. **Pinned player with bottom sheets.** The player stays fixed while the rest scrolls; discussion
   and the note open as sheets over the lower part of the screen. Best for writing a note while
   watching, and the most frontend work. Deferred, not rejected: it can replace the *Notas* address
   later without touching the tab model.
3. **Desktop side panel for discussion and notes.** Lesson left, a sticky panel right. Solves desktop
   only and needs a second layout for phones. Rejected in favour of one structure at every width.
4. **Discussion as a tab.** Reviewed in the mockup. It reduces the community to a counter — a hidden
   discussion gets fewer posts — and a student could not comment while reading notes. Rejected by
   the product owner: the discussion is its own block below the tabs.
5. **Demonstrations stay a separate page.** No work, but the student leaves the lesson to see them.
   Rejected: the address is kept, the page becomes a tab.
6. **Tabs as client state or a query parameter.** One route, a `?view=` value. It collides with the
   `?tab=` the demonstrations already own, would need redirects for the two existing addresses, and
   loads every tab's code up front. Rejected in favour of nested routes.
7. **Thumbnails captured at upload.** A frame drawn to a canvas in the uploader and stored as a second
   object. It adds a second presign per video, an orphan to clean when the video is deleted, and
   nothing for media already uploaded. Deferred by the product owner; the numbered tile ships first.
8. **Derive the order and the name from the file name.** No schema change. It makes the upload's
   file name part of the product — renaming means re-uploading — and cannot express an order the
   names do not already sort into. Rejected; the file name is only the fallback title.
9. **Subtopics first inside *Aula* on branch topics.** The first draft of this RFC. A topic can hold
   subtopics and media at the same time, and nothing says in advance which the student came for, so
   one of them always pushes the other down. Rejected by the product owner in favour of a
   *Subtópicos* tab.
10. **Hide the discussion under *Demonstrações*.** It would give the list the whole page. Rejected by
    the product owner: the composer must be available wherever the student is.

## Implementation Plan

About **8.5 dev days**, in four phases that each ship on their own, delivered as **milestone 32**.
Phases 1 and 2 need no API change.

### Phase 1 — Tab shell (~3 days, web only)
Shared layout and `TopicPageContext`; `TopicTabs` with the visibility rules of §2; *Aula*, *Notas*,
*Demonstrações* and *Subtópicos* as nested routes; `SubmissionsPage` inside the shell with a
segmented control; the discussion as a persistent block below the tab block; empty sections removed;
dictionary keys in both languages.

### Phase 2 — Playlist and widths (~2 days, web only)
`VideoPlaylist` and `MaterialsList` replace the accordion; the list uses the API's own order and the
file-name fallback title; the fluid shell and the three width bands of §6; text clamp.

### Phase 3 — Title and order (~2.5 days, API then web)
Migration, entity, port, repository, the two routes, OpenAPI; then the backoffice title field and
reordering, and the catalog reading `title` and `sortOrder`.

### Phase 4 — Duration (~1 day, API then web)
`durationSeconds` on finalize; the uploader reads it; the playlist shows it.

## Tradeoffs & Risks

| Risk | Mitigation |
|---|---|
| The header is unchanged, so on a phone the tab bar starts below the stat tiles, progress bar and badges | Accepted: header content is deferred to its own RFC. The tab bar is sticky, so it stays reachable once scrolled |
| Opening *Notas* hides the video the student is taking notes on | Accepted for this RFC. The note keeps its own address, so Alternative 2 can later place it beside the player without changing the tabs |
| Under *Demonstrações* the discussion sits below the list | The class list is cursor-paginated behind *load more*, so the first page bounds the distance |
| Four tab labels may not fit the narrowest phones | Labels carry no counters and fit at 360 px in the mockup; sideways scroll with the active tab kept in view is the fallback |
| A container topic has no *Aula* tab, so the tab set differs between topics | The order never changes and the page always opens on the first available tab; a QA pass covers leaf, mixed and container topics |
| RFC 0023 (Draft) edits the same `MediaList.tsx` this RFC splits | Whichever lands second adapts. The playlist row and the materials row are the two places its tick goes |
| RFC 0027 (proxy demonstrations, in flight) touches the submissions UI this RFC re-homes | The submissions components are moved, not rewritten; whichever lands second rebases onto the other |
| Existing links to `/catalog/{id}/submissions[/{sid}]` | The addresses are kept, not redirected; a Phase 1 test opens both |
| The layout turns one page fetch into a context shared by several routes | The topic is fetched once in the layout; tabs read the context and fetch only their own data |
| Concurrent uploads share a `sort_order` | Total order through `created_at, id`; cleared by the next reorder |
| `reorder` rejects a list made stale by a concurrent upload | The backoffice reloads the list and keeps the user's pending order where ids still match |
| Old videos have no duration | The row simply omits it; nothing else reads the field |
| The migration number is taken before this lands | Number assigned when the migration is written; `check-migrations` guards the sequence |

## Success Criteria

- **Phase 1.** The tab bar follows the header on every topic. A leaf shows *Aula*, *Notas*,
  *Demonstrações* and no *Subtópicos*; a topic with subtopics shows *Subtópicos* last; a container
  topic has no *Aula* and opens on *Subtópicos*. `/catalog/{id}/notes`, `/catalog/{id}/subtopics`,
  `/catalog/{id}/submissions`, `/catalog/{id}/submissions?tab=class` and
  `/catalog/{id}/submissions/{sid}` each open on the right tab after a reload, and Back returns to
  the previous tab. Opening `/catalog/{id}` issues no request to the submissions summary, the submissions list or the
  notes routes. Text typed in the discussion composer is still there after switching tabs, and the
  composer is present under all four tabs. A leaf with no text and no media renders one empty
  state. `check-i18n-coverage` passes with identical keys in both dictionaries.
- **Phase 2.** A topic with four videos mounts exactly one `<video>` element; choosing each row in
  turn and watching it reports *watched* once per media id. At 390, 820, 1180, 1440 and 2560 px wide
  the page has no horizontal scroll, the player is fully inside the viewport height, and the shell
  is never wider than 1440 px. The playlist is beside the player from 1024 px and below it under
  that.
- **Phase 3.** After the migration, every topic's media comes back in the order it had before
  (oldest first). A reorder in the backoffice is the order the catalog shows after a reload. A
  `content_creator` can rename and reorder; a `student` gets `403` on both routes. `reorder` with a
  missing or foreign id answers `400` and changes no row.
- **Phase 4.** A video uploaded through the backoffice shows its duration in the playlist; one
  uploaded by the importer shows none and plays normally.

## Open Questions

None open.

### Resolved Decisions

| Date | Decision | Decider |
|---|---|---|
| 2026-12-03 | Tabs, not a trimmed scroll or sheets (Alternatives 1–3) | Product owner |
| 2026-12-03 | Tab order is *Aula*, *Notas*, *Demonstrações* | Product owner |
| 2026-12-03 | The discussion is not a tab; it is its own block below the tab block | Product owner |
| 2026-12-03 | *Demonstrações* becomes a tab and loads when opened | Product owner |
| 2026-12-03 | A topic's videos are shown as a list, one player | Product owner |
| 2026-12-03 | *Subtópicos* is a tab, the last one, shown only when the topic has subtopics | Product owner |
| 2026-12-03 | The discussion and its composer stay under every tab, *Demonstrações* included, so a student can comment wherever they are | Product owner |
| 2026-12-03 | The layout must hold from tablet to very wide desktop; the width bands of §6 are the proposal that answers it | Product owner (requirement), author (bands) |
| 2026-12-03 | A topic with subtopics but no text and no media has no *Aula* tab and opens on *Subtópicos* | Product owner |
| 2026-12-03 | Tab labels carry no counters (neither demonstrations nor subtopics) | Product owner |
| 2026-12-03 | This RFC ships as milestone 32 | Product owner |

### Implementation notes (Milestone 32, merged 2026-12-09, PR #96)

Where the delivered code differs from the design above:

- **Two-column *Aula* starts at a 1180 px viewport, not 1024 px.** The catalog sidebar takes 280 px
  from 1024 px, which left a 290 px player beside the playlist. Between 1024 and 1179 px the lesson
  stays in one column; the shell's own bands (1200 px from 1024 px, 1440 px from 1536 px) are as designed.
- **Reorder answers `{ "data": Media[] }`**, the envelope of the existing media listing, not a bare
  array. A stale list is `400 MediaOrderStale`; `orderedIds` holds the topic's *ready* media only.
- **Bodies are validated with `@hono/zod-openapi` route schemas**, the pattern the media routes
  already use, not `@ValidateBody`. Finalize validates its optional body in the handler, because the
  web client has always sent an empty JSON body there.
- **`updateMedia` and `reorderMedia` live in `apps/web/src/lib/admin-media-api.ts`**, where the admin
  media calls and the `Media` type already were; `topics-api.ts` re-exports the type.
- **A topic visit is reported once per page view**, on the first interaction with the player or a
  row. It used to be sent on every `timeupdate`.
- **The demonstrations' *Mine* / *Class* / *All* control has no arrow-key navigation**; each button is
  reached with Tab and pressed with Enter or Space.

### Deferred

Recorded here and in the repository's `CLAUDE.md` (*Deferred product decisions*) so they are picked
up later.

| Item | Why deferred | Where it goes |
|---|---|---|
| Header content: the stat tiles, the progress bar that is always 0 % on a leaf, the badges strip repeated on every topic | The product owner wants it discussed on its own | Another RFC |
| Video thumbnails: real first frames instead of numbered tiles in the playlist | Recognised as important, not wanted in this deliverable | A later RFC or backlog item (design notes in Alternatives §7) |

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
  tick to the playlist and materials rows), RFC 0027 (proxy demonstrations — same submissions UI),
  RFC 0021 (demo seed — optional media titles)
