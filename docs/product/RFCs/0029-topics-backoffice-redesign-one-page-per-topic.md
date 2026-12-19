# RFC 0029: Topics backoffice redesign: one page per topic

**Date:** 2026-12-18
**Status:** Implemented
**Author:** raphaelsilva
**Revised:** 2026-12-18 (checked against the code in `main`: the admin topic list carries no media count, so rows count subtopics only; the move contract and the one-way archive are written down; the two Open Questions answered by the owner — R4, R5; deep links from the storage browser and `aq-mcp` added — §8, R7; the tree is removed only after the move dialog exists — *Implementation Plan*)
**Affected:**
- `apps/web/src/app/(protected)/admin/topics/page.tsx` (becomes the *start* screen: search, continue editing, root topics; the tree + detail split is removed)
- `apps/web/src/app/(protected)/admin/topics/[id]/layout.tsx` (new — the topic shell: path, title, status, actions, tab bar; loads the topic list once for every tab)
- `apps/web/src/app/(protected)/admin/topics/[id]/page.tsx` (new — the *Conteúdo* tab: title, Markdown, tags)
- `apps/web/src/app/(protected)/admin/topics/[id]/media/page.tsx` (new — the *Mídia* tab: `MediaUploader` + `MediaList`)
- `apps/web/src/app/(protected)/admin/topics/[id]/subtopics/page.tsx` (new — the *Subtópicos* tab: ordered child list)
- `apps/web/src/app/(protected)/admin/topics/[id]/settings/page.tsx` (new — the *Ajustes* tab: status, visibility, minutes, prerequisites, topic id, archive)
- `apps/web/src/context/admin-topic-context.tsx` (new — the topic list, the current topic and `refresh`, shared by the shell and the tabs)
- `apps/web/src/components/admin/topics/*` (new — `TopicTabs`, `TopicPicker`, `MoveTopicDialog`, `SubtopicList`, `TopicActionsMenu`, extracted from the 1,080-line page; plus `topic-tree.ts`, the tree helpers every screen shares)
- `apps/web/src/components/admin/MediaList.tsx` (row actions reachable at phone width; behaviour unchanged)
- `apps/web/src/components/admin/MoveMediaDialog.tsx` (its target-tree helper is shared with `MoveTopicDialog`)
- `apps/web/src/components/admin/storage/storage-owner-cell.tsx` (its topic link opens the topic instead of the tree — §8)
- `scripts/mcp/tools/authoring.mjs` (`review_link` returns the topic's own address — §8; the one file outside `apps/web`), with its row in `docs/onboarding.md`
- `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts` (new strings, identical keys)
- `apps/web/src/app/(protected)/admin/topics/__tests__/*` (rewritten per screen; every parity row below gets a test)

---

## Summary

Replace the single admin screen that shows the topic tree and the topic editor side by side with
**a start screen where the operator picks the topic to work on, and one page per topic** —
`/admin/topics/{id}` — whose body is four tabs: *Conteúdo*, *Mídia*, *Subtópicos* and *Ajustes*. The
tree stops being a permanent panel and becomes navigation: the path above the title, the
*Subtópicos* tab below it, and a search-driven topic switcher. The most important consequence: at
any width there is one job on screen, and **nothing the operator can do today is lost** — §
*Capability parity* lists every current action and where it lives after the change. No API route,
schema or permission changes: the redesign is built on the admin topic, tag and media calls the
screen uses today.

## Motivation

The product owner, 2026-12-18, in substance: *the tree and the topic content in the same window is
not easy or intuitive to manage, and it gets in the way a lot on mobile; I want to choose my
starting topic when I open the screen, and to interact better with the elements of a topic.* On
choosing the direction the same day: *we must not lose the functions that exist — not their layout,
their purpose: moving a topic in the tree, renaming a topic, renaming a media item, ordering media,
deleting, moving a media item to another topic.*

| Case today | What the operator meets | Covered by this RFC? |
|---|---|---|
| Opening the screen on a phone or a laptop | Below 1500 px the two panes collapse: selecting a topic hides the tree, *Voltar* hides the editor | Yes — one screen per job, by design rather than by collapse |
| Acting on a tree row on a phone | Title, status, *+ Filho*, *Arquivar* and *⇅* share one 36 px row | Yes — a row opens the topic; actions sit in a menu with 44 px targets |
| Moving a topic on a phone | A *⇅* mode: ▲▼ among siblings, tap another row to make it the parent, ✓ to confirm | Yes — an explicit destination picker |
| Managing six media items | They sit under a nine-field form, after the save button | Yes — their own tab |
| Working inside one branch of a deep tree | The whole tree is always shown from the roots | Yes — the start screen and the switcher scope the work to one topic |
| Sending a colleague to a topic | No address: selection is component state | Yes — every topic and tab has a URL |
| Setting prerequisites | A text field of comma-separated UUIDs | Yes — picked by title (§5) |

## Goals & Non-Goals

**Goals**
- A start screen at `/admin/topics`: search, *continue editing*, root topics, *new root topic*.
- A page per topic with four tabs, each addressable, usable at 390 px.
- **Full capability parity** with the current screen (§ *Capability parity*), enforced by tests.
- Moving a topic to any valid parent and position from a phone, without drag and drop.
- The existing page file split into components small enough to test one at a time.

**Non-Goals**
- No API, migration or permission change. The publish gate (`canPublish`, admin only) is carried
  over as is.
- No Markdown live preview beyond a *Visualizar* toggle that reuses the catalog renderer; a
  side-by-side editor is a later task.
- No bulk actions (multi-select, bulk status). Proposal C of the exploration covered those; see
  *Alternatives §2*.
- No change to the catalog topic page (RFC 0028) or its deferred header decisions.
- No video thumbnails in the media list (deferred in RFC 0028).
- No per-topic presentation settings. The owner plans them for later; *Ajustes* is where they will
  go, so the tab is built as a list of sections that can take more.
- No media count on topic rows. `GET /admin/topics` does not return one (see *Current State*), and
  adding it is an API change this RFC does not make; rows count subtopics, and the *Mídia* tab
  shows its own list.
- No way to restore an archived topic. Archiving is one-way in the product today (see *Current
  State*) and stays so; an *unarchive* action is a separate decision.

## Current State (for reference)

Everything lives in `apps/web/src/app/(protected)/admin/topics/page.tsx` (1,080 lines), one client
component holding ~25 state variables.

- **Layout** — tree pane and detail pane are siblings (`page.tsx:830-851`). Under the `detail`
  breakpoint (1500 px, `globals.css:71`) each hides the other based on `selectedId`.
- **Tree row** (`page.tsx:611-783`) — expand toggle, drag handle, title (double click / double tap
  renames inline), status badge, *+ Filho*, *Arquivar*, and the phone-only *⇅* control.
- **Topic move** — desktop: HTML drag and drop with three drop zones per row, before / child /
  after (`getDropPosition`, `handleDrop`, `page.tsx:54-64, 562-591`). Phone: `moveNodeLocally` +
  `confirmMove` (`page.tsx:365-409`). Both call `POST /admin/topics/{id}/move` with
  `{ newParentId, newSortOrder }`; a cycle answers `409` → `WOULD_CYCLE`.
- **Detail form** (`page.tsx:887-1008`) — title, status, visibility, Markdown, minutes, tags
  (`TagCombobox`), prerequisite ids; one *Salvar* for all of it. `status` is sent only when changed
  (`page.tsx:495-502`).
- **Media** (`page.tsx:1010-1041`) — `MediaUploader` and `MediaList`. The list already does inline
  title edit and clear, reorder by drag and by up/down buttons, open, move to another topic
  (`MoveMediaDialog`) and delete.
- **Data** — one `GET /admin/topics` returns every node; the tree is built client-side
  (`buildTree`). `GET /admin/topics/{id}` exists and is unused by this page. The list carries each
  node's tags and prerequisite ids but **no `mediaCount`** — only the single-topic read computes
  it (`D1TopicNodeRepository.listAll` vs `findById`).
- **The move contract** — `newSortOrder` is a **position in the destination's sibling list with the
  moved topic taken out**: `0` is first, a value past the end is clamped, and an omitted value
  means last. The server then renumbers the destination, and the group the topic left, without
  gaps (`D1TopicNodeRepository.move`). The drag code sends the target's own `order` (or
  `order + 1` for *after*), counted with the moved topic still in the list, so a topic dragged
  down inside its own parent lands one place too low; the new screens compute the position from
  the list instead (§6).
- **Archive** — `DELETE /admin/topics/{id}` archives the topic **and every descendant**, and the
  confirm dialog says so. Nothing clears the `archived` flag afterwards: saving the status select
  back to *draft* changes `status` and leaves the topic archived. Archiving is one-way today.
- **Links into the screen** — two places point at `/admin/topics` and say in their own code that a
  topic has no address: the storage browser's owner cell (`storage-owner-cell.tsx`) and the
  `review_link` tool of `aq-mcp` (`scripts/mcp/tools/authoring.mjs`).

## Proposed Design

Mock-ups of every screen named below: the *A* row of the design canvas linked in *References*.

### 1. Routes

| Route | Screen |
|---|---|
| `/admin/topics` | Start: pick a topic |
| `/admin/topics/{id}` | Topic · *Conteúdo* |
| `/admin/topics/{id}/media` | Topic · *Mídia* |
| `/admin/topics/{id}/subtopics` | Topic · *Subtópicos* |
| `/admin/topics/{id}/settings` | Topic · *Ajustes* |

Tabs are route links, as in RFC 0028's `TopicTabs`. `/admin/topics/{id}` is always *Conteúdo*: a
topic's address never redirects by what the topic holds (R4). An unknown id renders a not-found
state with a link back to the start screen. Every route keeps today's guard — `admin` and
`content_creator` only, anyone else is sent to the dashboard.

### 2. Data: one list, shared

`admin/topics/[id]/layout.tsx` calls `client.adminTopics.list()` once and exposes
`{ nodes, topic, ancestors, children, siblings, refresh }` through `AdminTopicContext`. Every tab
reads from it, so switching tabs costs no request, and the path, the sibling list, the move picker
and the prerequisite picker all work from the same array the page holds today. The start screen
makes the same call. This keeps the current single-request behaviour; fetching one topic at a time
is not needed at today's tree sizes.

### 3. Start screen (`/admin/topics`)

- **Search** by title or tag over the loaded list; results show the path of each match.
- **Continuar editando** — the last topics opened on this device, most recent first, from
  `localStorage` (ids only; an id no longer in the list is dropped silently).
- **Tópicos raiz** — one row per root: title, status and its number of subtopics, counted from
  the loaded list. These are the same rows as the *Subtópicos* tab (§5) with the same menu, so
  **roots are reordered here** — by drag or ▲▼ — since a root has no parent page to list it.
  Archived roots are shown by default, dimmed and in a group after the live ones, with a toggle
  that hides them (R5); the toggle's state is kept on the device, like *Continuar editando*.
- **Novo tópico raiz** — the existing `CreateModal`; on success it opens the new topic.

### 4. Topic shell

- **Path** — `Tópicos / Programa / 9º Kyu`, each segment a link. On a phone it collapses to a back
  link to the parent (or to the start screen for a root).
- **Title + status badge.** The title is renamed in the *Conteúdo* tab and from the actions menu.
- **Trocar de tópico** — opens `TopicPicker` (the start screen's search in a dialog).
- **Actions menu (⋯)** — *Renomear*, *Novo subtópico*, *Mover para…*, *Arquivar*, *Copiar ID*.
- **Em {pai}** (desktop, beside the tab body) — the topic's siblings in order, the current one
  marked, and *Subir para {pai}*; the replacement for glancing at the tree.

### 5. Tabs

**Conteúdo** — title, Markdown (*Escrever* / *Visualizar*), tags. On a phone the Markdown area
takes the remaining height and *Salvar* sits in a sticky bar that also shows *Alterações não
salvas*.

**Mídia** — the upload area with the limits from `packages/shared/domain/media/limits.ts`, then
`MediaList`. Desktop keeps every control on the row: drag handle, position, inline title, ▲▼,
*Abrir*, *Mover para…*, *Excluir*. At phone width (under 640 px) a row shows title and file, and a ⋯ button opens
a sheet with *Renomear*, *Mover para cima*, *Mover para baixo*, *Mover para outro tópico…*, *Abrir
arquivo*, *Excluir*; a *Reordenar* toggle shows ▲▼ on every row for sorting several items.
`MediaList`'s logic (optimistic reorder, stale-list reload, title save on blur/Enter) is unchanged.

**Subtópicos** — the topic's children in order. A row: drag handle, position, title, its number
of subtopics, status, *Abrir*, and a ⋯ menu (*Renomear*, *Mover para cima / baixo*, *Mover para…*, *Arquivar*).
Dragging reorders among siblings. *Novo subtópico* creates a child of this topic. Archived
children sit in a dimmed group after the live ones, under the same toggle as the start screen,
and take no part in reordering: ▲▼ and drag move a topic past its neighbouring live sibling.

**Ajustes** — status (the publish option only for `admin`, with today's helper text and
`publishForbidden` message), visibility, estimated minutes, prerequisites, the topic id with a copy
button, and *Arquivar*. Prerequisites become a picker over the loaded list — chips with titles,
stored as ids exactly as today; an id that matches no loaded topic is shown as a raw-id chip rather
than dropped.

*Conteúdo* and *Ajustes* each save with their own `PATCH /admin/topics/{id}` carrying only their
fields; `status` still travels only when it changed. Leaving a tab with unsaved edits asks before
discarding them. The question is asked on every in-app link (the tab bar, the path, the switcher,
the sibling list and the application sidebar) and on reload or close; the browser's Back button
is not intercepted, because the App Router offers no way to hold a history navigation (see
*Tradeoffs*).

### 6. Moving a topic

`MoveTopicDialog` (full screen on a phone) replaces both the cross-tree drag and the *⇅* mode:

1. **Destination** — *Raiz (sem tópico pai)* or any topic, as an indented, searchable radio list.
   The topic itself and its descendants are shown disabled; the current parent is labelled.
2. **Posição** — *No início*, *No fim*, or *Depois de {irmão}* within the chosen parent.
3. *Mover para cá* → `POST /admin/topics/{id}/move { newParentId, newSortOrder }`.

The position is sent as the move contract defines it (*Current State*): the index in the chosen
parent's children **with the moved topic taken out** — *No início* is `0`, *Depois de {irmão}* is
that sibling's index plus one, *No fim* omits the field. The ▲▼ and drag reorders in *Subtópicos*
use the same rule, so moving down inside a parent lands where the operator put it.

`WOULD_CYCLE` keeps the dialog open with the existing message. The dialog is reachable from the
shell's menu and from each row of *Subtópicos*, so a child can be moved elsewhere without opening
it. Reordering among siblings stays one gesture: drag, or ▲▼.

### 7. Capability parity

The contract of this RFC. Each row is an action available today and its home afterwards; each gets
at least one web test, and the milestone is not done while any row is uncovered.

| # | Today | After |
|---|---|---|
| 1 | See the whole tree, expand / collapse | Start screen (roots + search) → *Subtópicos* tab per level; path and sibling list for context |
| 2 | Create a root topic | *Novo tópico raiz* on the start screen |
| 3 | Create a child (*+ Filho*) | *Novo subtópico* in the *Subtópicos* tab and in the actions menu |
| 4 | Rename a topic inline (double click / tap) | *Renomear* in the actions menu and in a subtopic row's menu |
| 5 | Rename a topic in the form | Title field in *Conteúdo* |
| 6 | Reorder a topic among siblings (drag; ▲▼ on a phone) | Drag in *Subtópicos*, or in *Tópicos raiz* for a root; ▲▼ in the row menu |
| 7 | Move a topic under another parent, or to the root (drag onto a row; *⇅* + tap) | *Mover para…* → `MoveTopicDialog` |
| 8 | Cycle guard on move | Descendants disabled in the dialog; `WOULD_CYCLE` message kept |
| 9 | Archive a topic and its descendants (row button, confirm) | *Arquivar* in the actions menu, the row menu and *Ajustes*, same confirm and the same cascade |
| 10 | Edit Markdown content | *Conteúdo* |
| 11 | Edit tags (search, create) | *Conteúdo*, same `TagCombobox` |
| 12 | Change status; publish is admin-only | *Ajustes* (the only place a topic is published) |
| 13 | Change visibility | *Ajustes* |
| 14 | Edit estimated minutes | *Ajustes* |
| 15 | Edit prerequisites | *Ajustes*, picker by title |
| 16 | Read the topic id | *Ajustes* and *Copiar ID* |
| 17 | Upload media (multiple, progress, cancel) | *Mídia*, same `MediaUploader` |
| 18 | Rename a media item / clear its title | *Mídia*: inline on desktop, *Renomear* in the sheet on a phone |
| 19 | Reorder media (drag; ▲▼) | *Mídia*: same on desktop; sheet items and *Reordenar* mode on a phone |
| 20 | Open / download a media file | *Abrir* |
| 21 | Move a media item to another topic | *Mover para…*, same `MoveMediaDialog` |
| 22 | Delete a media item (confirm) | *Excluir* |
| 23 | Archived topics visible, dimmed | Visible by default, dimmed and listed last on the start screen and in *Subtópicos*; a toggle hides them |
| 24 | Content creators edit but cannot publish | Unchanged |

### 8. Links into a topic

A topic having an address is a goal of this RFC, so the two places that could not link to one are
updated with it:

- **Storage browser** — the owner cell of a media object links to `/admin/topics/{id}/media`, the
  tab where that file is managed. A media whose topic is gone keeps today's text.
- **`aq-mcp` `review_link`** — returns `{webOrigin}/admin/topics/{id}` and drops the *select the
  topic by title* hint; its description, its test and its row in `docs/onboarding.md` follow. The
  tool stays read-only and nothing else about the server changes.

## Alternatives Considered

1. **Editor in focus, collapsible tree (proposal B).** One page kept; the tree becomes a rail on
   desktop and a bottom sheet on a phone, scoped to a chosen branch. Smallest change, but the two
   panes still compete on mid-size screens, the form stays one long column and topics get no
   address. **Rejected** by the product owner in favour of A, 2026-12-18.
2. **Full-screen tree-table with a slide-over editor (proposal C).** Best for reviewing many
   topics at once (status, visibility, media count as columns), weak for writing content in a 480 px
   panel, and on a phone the panel is a full screen anyway. **Deferred, not rejected**: a tree-table
   *overview* could later be a view of the start screen, and is where bulk actions would live.
3. **Keep a mini-tree rail inside the topic page.** Brings back the split this RFC removes. The
   path, the sibling list and the switcher cover the same need in less space. **Rejected**; revisit
   if operators report losing their place in deep trees.
4. **Keep cross-tree drag and drop as the way to change a parent.** With one level per screen there
   is no second level to drop onto, and it never worked on touch. **Replaced** by the destination
   picker; drag stays for sibling order.
5. **Fetch one topic per page (`GET /admin/topics/{id}`) plus children.** Smaller payloads, but the
   path, pickers and search need the whole list anyway. **Deferred** until a tree is large enough
   to matter.

## Implementation Plan

About 6.5 dev days, frontend only apart from one line of `aq-mcp`. Each phase ships behind the
same route without breaking the screen, and **the old tree is deleted only once every parity row
has its new home** — so the move dialog (Phase 3) lands before the start screen replaces the tree
(Phase 4).

### Phase 1 — Extraction (~1 d)
Split `page.tsx` into components, the shared tree helpers and `AdminTopicContext` with no visual
change; existing tests keep passing. Share the target-tree helper between the media and topic move
dialogs.

### Phase 2 — Topic shell and tabs (~2 d)
`[id]/layout.tsx`, the four tab pages, the actions menu, per-tab save and the unsaved-changes
guard. The old page links each tree row to the new address and keeps working beside it.

### Phase 3 — Move dialog, pickers and phone media actions (~2 d)
`MoveTopicDialog` and sibling reorder in *Subtópicos*; `TopicPicker` as the switcher and as the
prerequisite picker; the media action sheet and *Reordenar* mode. The three are independent of
each other.

### Phase 4 — Start screen (~1 d)
The new `/admin/topics` with search, *continue editing* and the root list. The tree + detail split
is deleted here, with its drag and *⇅* code.

### Phase 5 — Deep links and parity pass (~0.5 d)
The storage browser and `review_link` point at the topic (§8). Then one test per parity row, the
i18n coverage check, and a QA run at 390 px and 1280 px.

## Tradeoffs & Risks

| Risk | Mitigation |
|---|---|
| The whole tree is no longer visible at a glance | Path, sibling list and search; alternative §2 remains open as an overview |
| Changing a topic's parent takes a dialog instead of one drag | Sibling reorder stays a drag; the dialog works on touch, which the drag never did |
| A parity row is dropped during the rewrite | The parity table is the acceptance list; Phase 5 maps one test to each row |
| Two save buttons (*Conteúdo*, *Ajustes*) instead of one | Each tab shows its own unsaved state and guards navigation |
| Stale list after another operator's change | `refresh` after every write, as today; a missing id renders not-found |
| *Continue editing* differs per device | It is a convenience only; search and roots always reach every topic |
| The browser's Back button leaves a tab without the unsaved-changes question | Every in-app link and reload asks; the sticky bar shows *Alterações não salvas* the whole time; revisit if the framework gains a navigation guard |
| Rows no longer hint at how much media a topic holds | The *Mídia* tab is one tap away; a count on rows needs the list to return `mediaCount` and can be added by a later, backend-first task |
| An old habit or bookmark opens `/admin/topics` expecting the tree | The address stays and shows the start screen, where search and the roots reach every topic |

## Success Criteria

- Every row of *Capability parity* passes its test, at 390 px and at 1280 px.
- On a 390 px screen: creating a subtopic, moving a topic to another parent, renaming and
  reordering a media item and moving it to another topic are each completed without horizontal
  scrolling and with touch targets of at least 44 px.
- A topic URL pasted into a new tab opens that topic on the same tab.
- A media object's owner link in the storage browser opens that topic's *Mídia* tab, and
  `review_link` returns the topic's own address; `node --test 'scripts/mcp/**/*.test.mjs'` passes.
- No API route, OpenAPI schema or migration is touched; `make test-api` is unaffected.
- `check-i18n-coverage.js` passes and both dictionaries hold identical keys.
- No file under `admin/topics/` exceeds ~300 lines.

## Open Questions

None. The two questions this RFC opened with are answered in R4 and R5.

### Resolved Decisions

- **R1 — Direction.** Proposal A, one page per topic (product owner, 2026-12-18).
- **R2 — Parity.** Every existing capability is kept in purpose, not in layout (product owner,
  2026-12-18); § *Capability parity* is the list.
- **R3 — Publishing lives in *Ajustes* only.** No quick *Publicar* button in the header (product
  owner, 2026-12-18). *Ajustes* is meant to grow: the owner plans per-topic presentation settings
  later (not in this RFC), and they will land in this tab.
- **R4 — A topic always opens on *Conteúdo*.** `/admin/topics/{id}` never redirects to
  *Subtópicos* for a container topic; the same address shows the same tab (product owner,
  2026-12-18).
- **R5 — Archived topics are visible by default.** Dimmed, as today, and listed after the live
  ones, with a toggle to hide them (product owner, 2026-12-18).
- **R6 — Rows count subtopics, not media.** The list endpoint returns no media count and this RFC
  stays frontend-only; the count is not worth an API change here (product owner, 2026-12-18).
- **R7 — The storage browser and `aq-mcp` link to the topic.** Both are updated in this RFC's
  milestone; `scripts/mcp/tools/authoring.mjs` is the one file touched outside `apps/web`
  (product owner, 2026-12-18).

## References

- Design canvas, row *A* (A1–A6): https://claude.ai/artifact/AMbvgLvsSMpWoPq3pjuCvQ
- Relevant code: `apps/web/src/app/(protected)/admin/topics/page.tsx`,
  `apps/web/src/components/admin/MediaList.tsx`, `MoveMediaDialog.tsx`, `MediaUploader.tsx`,
  `apps/web/src/lib/admin-topics-api.ts`, `admin-media-api.ts`,
  `apps/api/src/routes/admin/topics.ts`
- Related RFCs: RFC 0028 (catalog topic page tabs; media title and order), RFC 0025 §2 (publish
  gate; the `aq-mcp` authoring tools)
- Milestone: [M33](../milestones/33-topics-backoffice-redesign-one-page-per-topic/milestone.md)
