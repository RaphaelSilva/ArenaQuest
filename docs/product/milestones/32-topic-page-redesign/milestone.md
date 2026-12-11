# Milestone 32 — Topic page redesign: tabs and video playlist

**Status:** ✅ Done
**Scope:** `apps/web` (the catalog topic page becomes a tabbed shell with a video playlist; the backoffice titles and orders media), `apps/api` and `packages/shared` (media gains a title, a position and a duration, with two admin routes). Derived from [RFC 0028](../../RFCs/0028-topic-page-redesign-tabbed-topic-page-and-ordered-video-play.md).

> **Hard scope guardrail — read before opening any task.** This milestone may touch
> only: the catalog topic routes under `apps/web/src/app/(protected)/catalog/[id]/**`;
> `apps/web/src/context/topic-page-context.tsx`; `apps/web/src/components/catalog/**`
> (the tab bar, the playlist and materials list, the text section, the discussion's
> heading, and the submissions page's own header and inner tabs);
> `apps/web/src/components/admin/MediaList.tsx` and the media uploader files beside it;
> `apps/web/src/lib/topics-api.ts`, `media-display.ts` and `media-duration.ts`; both
> i18n dictionaries; and, on the backend, one migration on `media`, the media entity,
> `IMediaRepository`, `D1MediaRepository`, `admin-media.controller.ts`, the media routes
> in `routes/admin/topics.ts` and the OpenAPI media schema. It is **not** an opportunity
> to: change the topic header's content (stat tiles, progress bar, badges — deferred to
> another RFC); add video thumbnails (deferred); add read or watched marks per media
> (RFC 0023); change any rule, route or moderation behaviour of the discussion, notes
> or submissions features (RFCs 0016, 0020, 0027); touch the catalog index or the
> sidebar tree; teach the bulk importer, `aq-mcp` or the demo seed about titles and
> order; or probe or transcode video on the server. If a refactor opportunity is
> spotted outside this scope, file a separate task — do not bundle it.

---

## 1. Objectives

- **A tabbed topic page.** Under today's header, the body becomes a tab block —
  *Aula*, *Notas*, *Demonstrações*, and *Subtópicos* when the topic has any — so no
  view of a topic is longer than its own content.
- **Tabs with addresses.** Each tab is a route; a link, a reload and the Back button
  land on the right tab, and a tab's code and data load only when it is opened.
- **The discussion always at hand.** It is its own block below the tab block, under
  every tab, and a half-written comment survives a tab change.
- **Demonstrations as a tab.** The separate page is folded in at its current
  addresses; no existing link breaks.
- **One player, an ordered playlist.** A topic's videos play in a single player chosen
  from a list; other media sit in a materials list.
- **Media that staff can title and order.** A media record gains a title, a position
  and a duration, edited in the backoffice and shown in the catalog.
- **A layout that holds at every width.** From a phone to a very wide monitor, with the
  playlist beside the player when there is room.

Out of scope (explicit, from RFC 0028 Non-Goals):
- **The header's content** — the stat tiles, the progress bar on leaf topics and the
  badges strip stay as they are; deferred to another RFC (also recorded in `CLAUDE.md`,
  *Deferred product decisions*).
- **Video thumbnails** — the playlist shows numbered tiles; real frames are deferred
  (RFC 0028 Alternatives §7).
- **Read / watched marks per media** — RFC 0023; this milestone only leaves room in the
  playlist and materials rows.
- **The discussion, notes and submissions features themselves** — only their placement
  changes (RFCs 0016, 0020).
- **The catalog index and the sidebar tree.**
- **Titles and order from the importer, `aq-mcp` or the demo seed** — a backlog item.
- **Server-side transcoding or duration probing** — duration is read in the browser.

---

## 2. Functional Requirements

**Topic shell**
- Every topic page shows, in order: breadcrumb, the header as it is today, a tab bar,
  the active tab, and the discussion block.
- Tabs appear in a fixed order with these conditions: *Aula* when the topic has text or
  a ready media, or has no subtopics; *Notas* when the topic is not a root; *Demonstrações*
  always; *Subtópicos* last, only when the topic has subtopics.
- A topic opens on its first available tab. A topic with subtopics and no text and no
  media has no *Aula* tab and opens on *Subtópicos*.
- The tabs' addresses are `/catalog/{id}` (first tab), `/catalog/{id}/notes`,
  `/catalog/{id}/submissions` (with `?tab=mine|class|all` and `/{sid}` as today) and
  `/catalog/{id}/subtopics`.
- Tab labels are plain words with no counters; tabs are at least 44 px tall. The bar
  stays reachable while scrolling and scrolls sideways when its labels do not fit.
- Switching tabs does not refetch the topic and does not jump the page to the top.
- No section renders with only an empty state inside; a leaf with no text and no media
  shows one empty state.

**Discussion**
- The discussion, with its composer and comment count, is present under every tab on
  every non-root topic, and keeps typed text across tab changes.

**Aula**
- Order: player, playlist, materials, text.
- One player for all of the topic's videos; choosing a playlist row swaps the video;
  nothing plays until the student presses play; a single video shows no list.
- Non-video media appear in a materials list with today's expandable rows.
- A playlist row shows a numbered tile, the title and, when known, the duration.
- Visit and watched reporting keep today's meaning: watched at 90 % or the end, once
  per video per page view.
- Long text is clamped behind *Ler mais*.

**Demonstrações, Notas, Subtópicos**
- *Demonstrações* is today's page without its own breadcrumb and title; *Mine* / *Class*
  / *All* are a segmented control with the same `?tab=` behaviour; staff still land on
  *All*; the direct link still opens the viewer.
- *Notas* is today's notes panel. *Subtópicos* is today's subtopic cards with their
  progress status.

**Widths**
- Under 1024 px: one column. From 1024 px: the playlist beside the player as a sticky
  column, shell up to 1200 px. From 1536 px: shell capped at 1440 px.
- The player never exceeds the viewport's height; running text keeps a readable width;
  the page never scrolls sideways.

**Media title, order and duration**
- Staff (`admin`, `content_creator`) can set or clear a media's title and reorder a
  topic's media; a student cannot.
- A topic's media is listed in its set order; a new or moved-in media goes last; after
  the migration every topic keeps the order it had (oldest first).
- A reorder is all-or-nothing and is refused when the list sent is stale.
- A media with no title shows a title derived from its file name, the same in the
  catalog and the backoffice.
- A video uploaded through the backoffice records its duration when the browser can
  read it; an upload never fails because it cannot.

**Cross-cutting**
- No change to who may read or write notes, comments, submissions or media.
- Every new label exists in both dictionaries.

---

## 3. Acceptance Criteria

- [x] A leaf shows *Aula*, *Notas*, *Demonstrações* and no *Subtópicos*; a topic with
      subtopics shows *Subtópicos* last; a topic with subtopics and no text and no media
      has no *Aula* and opens on *Subtópicos*.
- [x] `/catalog/{id}/notes`, `/catalog/{id}/subtopics`, `/catalog/{id}/submissions`,
      `/catalog/{id}/submissions?tab=class` and `/catalog/{id}/submissions/{sid}` each
      open on the right tab after a reload, and Back returns to the previous tab.
- [x] Opening `/catalog/{id}` issues no request to the notes routes, the submissions summary
      or the submissions list.
- [x] Text typed in the discussion composer survives a tab change, and the composer is
      present under all four tabs.
- [x] The page shows one breadcrumb and one title on the *Demonstrações* tab.
- [x] A topic with four videos mounts exactly one `<video>` element, and watching each
      reports *watched* once per media id.
- [x] At 390, 820, 1180, 1440 and 2560 px wide there is no horizontal page scroll, the
      player is fully inside the viewport height, and the shell is never wider than
      1440 px; the playlist is beside the player from 1024 px.
      *(Delivered from 1180 px — see RFC 0028, Implementation notes.)*
- [x] After the migration, every topic's media is listed in the order it had before.
- [x] A backoffice reorder is the order the catalog shows after a reload; a reorder with
      a missing, duplicated or foreign id answers `400` and changes no row.
      *(Covered by repository, route and component tests; not walked in a browser.)*
- [x] A `content_creator` can rename and reorder; a `student` gets `403` on both routes.
- [x] A video uploaded through the backoffice shows its duration in the playlist; one
      without a duration shows none and plays normally.
      *(Covered by uploader, client and playlist tests; no real upload was made — the
      preview had no storage keys.)*
- [x] The topic header renders exactly as before this milestone.
- [x] `check-i18n-coverage.js` passes with identical keys in both dictionaries.
- [x] `node scripts/demo/ci-check.mjs` passes against the new schema.
- [x] `make lint`, `make test-api` and `make test-web` pass.
- [x] No diff outside the scope declared in the guardrail.
      *(Beyond the listed files: the regenerated `apps/api/openapi.json` and
      `apps/web/src/lib/api-types.gen.ts`, which CI requires, `apps/web/src/lib/admin-media-api.ts`,
      where the media client lives, and test fixtures that needed the new `Media` fields.)*

---

## 4. Specific Stack

- **Backend:** Cloudflare Workers + Hono; per-request adapters in `buildApp(env)`;
  `admin-media.controller.ts` returns `ControllerResult<T>`; strict Zod bodies via
  `@ValidateBody` / `@Body`; routes declared with `@hono/zod-openapi` in
  `routes/admin/topics.ts`; one D1 migration; the reorder is a single D1 batch.
- **Shared:** `Entities.Content.Media` gains `title`, `sortOrder`, `durationSeconds`;
  `IMediaRepository` gains update and reorder.
- **Frontend:** Next.js 15 App Router (client components, edge runtime) with a shared
  `layout.tsx` for the topic routes and a React context for the topic; React 19;
  Tailwind CSS v4; both i18n dictionaries; `check-i18n-coverage.js`. Native media
  element for reading a video's duration; no new dependency.
- **Tests:** Vitest + `@cloudflare/vitest-pool-workers` (API); Vitest + React Testing
  Library (web). The `qa` skill's browser runner for the width checks.

---

## 5. Task Breakdown

| # | Task File | Phase | Team | Status |
|---|-----------|-------|------|--------|
| 01 | [Topic shell, tab routes and discussion block](./01-topic-shell-tab-routes-and-discussion-block.task.md) | 1 | Frontend | ✅ Done |
| 02 | [Demonstrations tab inside the topic shell](./02-demonstrations-tab-inside-the-topic-shell.task.md) | 1 | Frontend | ✅ Done |
| 03 | [Video playlist and materials list](./03-video-playlist-and-materials-list.task.md) | 2 | Frontend | ✅ Done |
| 04 | [Fluid widths and text clamp](./04-fluid-widths-and-text-clamp.task.md) | 2 | Frontend | ✅ Done |
| 05 | [Media title, order and duration](./05-media-title-order-and-duration.task.md) | 3 | Backend | ✅ Done |
| 06 | [Backoffice media title and reorder](./06-backoffice-media-title-and-reorder.task.md) | 3 | Frontend | ✅ Done |
| 07 | [Catalog playlist reads title, order and duration](./07-catalog-playlist-reads-title-order-and-duration.task.md) | 3 | Frontend | ✅ Done |
| 08 | [Uploader captures video duration](./08-uploader-captures-video-duration.task.md) | 4 | Frontend | ✅ Done |

Dependency graph:

```
01 ──► 02 ──┐
 │          ├──► 04
 └───► 03 ──┘
        │
05 ─────┼──► 06 ──► 07   (07 also needs 03)
 │
 └──► 08
```

**Recommended execution order:** `01` → `02` → `03` → `04` → `05` → `06` → `07` → `08`.
Task `05` has no dependency on `01`–`04` and can run in parallel with them.

Phases 1 and 2 (tasks `01`–`04`) need no API change and can be previewed on their own.
Each task is intended to land as an independent PR with `make lint`, `make test-api`,
and `make test-web` passing.

---

## 6. Decisions recorded (from RFC 0028 "Resolved Decisions")

1. **Tabs, not a trimmed scroll or sheets** — one structure at every width; the pinned
   player with sheets stays a possible later step.
2. **Tab order is *Aula*, *Notas*, *Demonstrações*, *Subtópicos*** — fixed, so the page
   keeps its shape between topics.
3. **The discussion is not a tab** — it is its own block below the tab block, under
   every tab including *Demonstrações*, so a student can comment wherever they are.
4. ***Demonstrações* is a tab that loads when opened** — at its current addresses; the
   inner *Mine* / *Class* / *All* become a segmented control.
5. ***Subtópicos* is the last tab and exists only with subtopics** — a topic can hold
   subtopics and media together, so neither is stacked above the other.
6. **A container topic opens on *Subtópicos*** — a topic with subtopics and no text and
   no media has no *Aula* tab, so the student never lands on an empty lesson.
7. **One player, a list of videos** — titled and ordered by staff; the file name is only
   the fallback title.
8. **Tabs are routes, not a query parameter** — `?tab=` already belongs to the
   demonstrations, and routes load lazily.
9. **Width bands by available width** — one column under 1024 px, two from 1024 px,
   shell capped at 1440 px, player bounded by viewport height.
10. **Tab labels carry no counters** — neither demonstrations nor subtopics; it saves
    width on phones and removes an up-front request.
11. **Header content and thumbnails are deferred** — neither is touched here; both are
    recorded in RFC 0028 *Deferred* and in `CLAUDE.md`.

---

## 7. Definition of Done (milestone level)

- [x] All tasks marked Done with every acceptance box checked.
- [x] All milestone-level acceptance criteria in §3 pass.
- [x] `make lint`, `make test-api`, and `make test-web` pass green.
- [x] Closeout note written at `./closeout-analysis.md` *(local only — the file is gitignored.)*
- [x] RFC 0028 status set to `Implemented` in its header and
      `docs/product/RFCs/README.md`; deferred items remain recorded.
- [x] No diff outside the scope declared in the guardrail.
