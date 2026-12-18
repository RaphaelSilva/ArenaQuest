# Milestone 33 — Topics backoffice redesign: one page per topic

**Status:** 📝 Draft
**Scope:** `apps/web` (the admin topics screen becomes a start screen plus one tabbed page per topic; the admin media list gains phone-width actions; the storage browser links to a topic) and one tool of `scripts/mcp` (`review_link` returns the topic's address). No API, schema or permission change. Derived from [RFC 0029](../../RFCs/0029-topics-backoffice-redesign-one-page-per-topic.md).

> **Hard scope guardrail — read before opening any task.** This milestone may touch
> only: the admin topic routes under `apps/web/src/app/(protected)/admin/topics/**`
> (the start page, the new `[id]/` layout and its four tab pages, and their tests);
> `apps/web/src/context/admin-topic-context.tsx` and its test; `apps/web/src/components/admin/topics/**`;
> `apps/web/src/components/admin/ActionMenu.tsx`; `apps/web/src/components/admin/MediaList.tsx`
> and `MoveMediaDialog.tsx` with their tests; `apps/web/src/hooks/use-unsaved-changes-guard.ts`;
> `apps/web/src/components/admin/storage/storage-owner-cell.tsx` and its test; both i18n
> dictionaries; and, outside `apps/web`, exactly `scripts/mcp/tools/authoring.mjs`, its test and
> the `review_link` row of `docs/onboarding.md`. It is **not** an opportunity to: change any API
> route, OpenAPI schema, migration or permission — the publish gate stays admin-only and is
> carried over as is; add a media count to topic rows (the list endpoint does not return one);
> add a way to restore an archived topic; build a side-by-side Markdown editor; add bulk actions
> or a tree-table overview; change the catalog topic page or its deferred header decisions
> (RFC 0028); add video thumbnails; add per-topic presentation settings; change `MediaUploader`,
> `TagCombobox` or the upload lifecycle; give `aq-mcp` any new tool or write path; or remove the
> `detail` breakpoint, which other admin screens use. If a refactor opportunity is spotted
> outside this scope, file a separate task — do not bundle it.

---

## 1. Objectives

- **A start screen where the operator picks a topic.** `/admin/topics` offers search, *Continuar
  editando*, the root topics and *Novo tópico raiz*, instead of a tree that is always open.
- **One page per topic, with an address.** `/admin/topics/{id}` and its three sibling routes show
  one job at a time — *Conteúdo*, *Mídia*, *Subtópicos*, *Ajustes* — and can be linked, reloaded
  and bookmarked.
- **Usable on a phone.** Every action is reachable at 390 px with no horizontal scroll and
  touch targets of at least 44 px.
- **Full capability parity.** Each of the 24 rows of RFC 0029 *Capability parity* has a home in
  the new screens and a test that proves it; nothing the operator can do today is lost.
- **Moving a topic without drag and drop.** A destination and position picker reaches any valid
  parent, or the root, from a phone.
- **A page that can be tested in pieces.** The 1,080-line page is split into components, shared
  tree helpers and one topic context; no file under `admin/topics/` exceeds about 300 lines.
- **Links that open the topic.** The storage browser and the `aq-mcp` `review_link` tool point at
  the topic itself.

Out of scope (explicit, from RFC 0029 Non-Goals):
- **Any API, migration or permission change** — the redesign uses the calls the screen makes
  today; the publish gate (`canPublish`, admin only) is carried over unchanged.
- **A side-by-side Markdown editor** — only an *Escrever* / *Visualizar* toggle that reuses the
  catalog renderer; a later task.
- **Bulk actions and a tree-table overview** — RFC 0029 *Alternatives §2*, deferred, not rejected.
- **The catalog topic page and its deferred header decisions** — RFC 0028 and `CLAUDE.md`,
  *Deferred product decisions*.
- **Video thumbnails in the media list** — deferred in RFC 0028.
- **Per-topic presentation settings** — planned by the owner for later; *Ajustes* is only built
  so that it can take more sections.
- **A media count on topic rows** — `GET /admin/topics` returns none; a backend-first task if it
  is ever wanted (RFC 0029, R6).
- **Restoring an archived topic** — archiving is one-way today and stays so; a separate decision.

---

## 2. Functional Requirements

**Access**
- Every screen answers `admin` and `content_creator`; any other role is sent to the dashboard,
  as today.

**Start screen (`/admin/topics`)**
- Search matches topic titles and tag names over the loaded list, ignoring case and accents, and
  each result shows the topic's path.
- *Continuar editando* lists the topics last opened on this device, most recent first; a topic
  that no longer exists is not shown.
- *Tópicos raiz* lists the root topics in order, each with its title, status and number of
  subtopics. A root is reordered here, by drag or by *Mover para cima / baixo*.
- Archived roots are visible by default, dimmed, in a group after the live ones; a toggle hides
  them and its state is remembered on the device.
- *Novo tópico raiz* creates a root and opens it.

**Topic shell (`/admin/topics/{id}` and its tabs)**
- Above every tab: the path to the topic, each segment a link (on a phone, one back link to the
  parent or to the start screen), the title and the status.
- Four tabs in a fixed order — *Conteúdo*, *Mídia*, *Subtópicos*, *Ajustes* — each with its own
  address. The topic's base address is always *Conteúdo*.
- A reload, a pasted link and the Back button land on the same topic and tab.
- Switching tabs issues no topic request.
- *Trocar de tópico* opens the start screen's search in a dialog.
- The actions menu offers *Renomear*, *Novo subtópico*, *Mover para…*, *Arquivar* and *Copiar ID*.
- On a desktop the topic's siblings are listed beside the tab, the current one marked, with a
  link up to the parent.
- An id that matches no topic shows a not-found state with a link to the start screen.

**Conteúdo**
- Edits the title, the Markdown content (*Escrever* / *Visualizar*) and the tags, and saves only
  those three.
- On a phone the save control stays in view and shows *Alterações não salvas* while there are any.

**Ajustes**
- Edits status, visibility, estimated minutes and prerequisites; shows the topic id with a copy
  button; archives the topic. It saves only its own fields, and status only when it changed.
- *Published* is offered to an `admin`, and to a content creator only when the topic is already
  published; a content creator sees why. A refused publish shows today's message and keeps the
  values typed.
- Prerequisites are picked by title and shown as chips; an id that matches no loaded topic stays
  visible as a raw-id chip and is kept on save.
- This is the only place a topic is published.

**Mídia**
- Upload and the media list work as today: several files with progress and cancel; rename and
  clear a title; reorder; open; move to another topic; delete with confirmation.
- Under 640 px a row shows the title and the file, and one button opens a sheet with every
  action; a *Reordenar* mode shows up and down controls on every row.

**Subtópicos**
- Lists the topic's children in order with position, title, number of subtopics and status;
  *Abrir* opens a child; the row menu offers *Renomear*, *Mover para cima / baixo*, *Mover para…*
  and *Arquivar*; dragging reorders.
- *Novo subtópico* adds a child at the end.
- Archived children follow the start screen's rule: dimmed, after the live ones, under the same
  toggle, and outside reordering.

**Moving a topic**
- *Mover para…* asks for a destination — the root or any live topic, searchable, with the topic
  itself and its descendants disabled and the current parent labelled — and a position: first,
  last, or after a named sibling.
- A move lands exactly where it was put, including a move down inside the same parent.
- A move that would create a cycle shows today's message and keeps the dialog open.

**Archiving**
- *Arquivar* asks for confirmation with today's text, which says that descendants are archived
  too, from the actions menu, a row menu and *Ajustes*.

**Unsaved changes**
- Leaving *Conteúdo* or *Ajustes* with unsaved edits through any in-app link, a reload or closing
  the page asks before discarding them. The browser's Back button is not intercepted.

**Links into a topic**
- In the storage browser, a media object's owner link opens that topic's *Mídia* tab.
- `review_link` returns the topic's own backoffice address.

**Cross-cutting**
- No change to who may read, write or publish topics and media.
- Every new label exists in both dictionaries; labels that no screen uses any more are removed
  from both.

---

## 3. Acceptance Criteria

- [ ] Each of the 24 rows of RFC 0029 *Capability parity* is covered by at least one web test
      whose name carries the row number, and all of them pass.
- [ ] `/admin/topics/{id}`, `/admin/topics/{id}/media`, `/admin/topics/{id}/subtopics` and
      `/admin/topics/{id}/settings` each open on the right topic and tab after a reload;
      `/admin/topics/{id}` shows *Conteúdo* for a topic with children and no content.
- [ ] Opening a topic issues one `GET /admin/topics`; switching between the four tabs issues no
      further topic request.
- [ ] Saving *Conteúdo* sends a `PATCH` whose body has only `title`, `content` and `tags`; saving
      *Ajustes* sends only `visibility`, `estimatedMinutes`, `prerequisiteIds`, and `status` only
      when it changed.
- [ ] As a `content_creator`: *Published* is absent on a draft, present on a published topic, and
      renaming a published topic succeeds. As an `admin`: publishing from *Ajustes* sends
      `status: 'published'`.
- [ ] Moving the second of four siblings to *Depois de* the third sends `newSortOrder: 2`; *No
      início* sends `0`; *No fim* sends no `newSortOrder`; moving to the root sends
      `newParentId: null`.
- [ ] In the move dialog the topic and each of its descendants cannot be chosen, and a `409`
      shows the cycle message with the dialog still open.
- [ ] A prerequisite id that matches no loaded topic is shown as a chip and is still in the
      `PATCH` body after a save that did not remove it.
- [ ] With unsaved edits in *Conteúdo*, following the *Ajustes* tab link asks before leaving, and
      declining keeps the typed text.
- [ ] At 390 px wide: creating a subtopic, moving a topic to another parent, renaming a media
      item, reordering it and moving it to another topic are each completed with no horizontal
      page scroll and with every control used at least 44 px in both dimensions.
- [ ] At 1280 px wide the media row still shows every control it shows today, and no screen
      scrolls sideways.
- [ ] An archived root is listed after the live roots, dimmed; the toggle hides it and the choice
      survives a reload.
- [ ] A media object's owner link in the storage browser leads to `/admin/topics/{id}/media`.
- [ ] `review_link` returns `{webOrigin}/admin/topics/{id}`, and
      `node --test 'scripts/mcp/**/*.test.mjs'` passes.
- [ ] The tree + detail split, its drag-and-drop code and the *⇅* mode no longer exist in the
      code base.
- [ ] No file under `apps/web/src/app/(protected)/admin/topics/` or
      `apps/web/src/components/admin/topics/` exceeds about 300 lines, tests excluded.
- [ ] `check-i18n-coverage.js` passes with identical keys in both dictionaries.
- [ ] `apps/api/**`, `packages/shared/**`, `apps/api/openapi.json` and
      `apps/web/src/lib/api-types.gen.ts` are unchanged.
- [ ] `make lint`, `make test-api` and `make test-web` pass.
- [ ] No diff outside the scope declared in the guardrail.

---

## 4. Specific Stack

- **Backend:** none. The screens call the existing `GET /admin/topics`, `POST /admin/topics`,
  `PATCH /admin/topics/{id}`, `POST /admin/topics/{id}/move`, `DELETE /admin/topics/{id}`, the
  admin tags search and the admin media routes, through `useApiClient()`.
- **Shared:** none.
- **Frontend:** Next.js 15 App Router; the topic routes are client components on the edge
  runtime with a shared `layout.tsx`, as the catalog topic routes are (RFC 0028); a React context
  holds the topic list; React 19; Tailwind CSS v4; both i18n dictionaries;
  `check-i18n-coverage.js`. Native drag events for reordering and `localStorage` for the
  per-device lists — no new dependency. The catalog's `MarkdownViewer` renders the preview.
- **Scripts:** `scripts/mcp/tools/authoring.mjs` (Node, stdio MCP tool) and its `node --test`
  suite.
- **Tests:** Vitest + React Testing Library (web); `node --test` (the MCP tool). The `qa` skill's
  browser runner for the 390 px and 1280 px checks.

---

## 5. Task Breakdown

| # | Task File | Phase | Team | Status |
|---|-----------|-------|------|--------|
| 01 | [Extract the topics page into components, tree helpers and a topic context](./01-extract-page-components-and-topic-context.task.md) | 1 | Frontend | ✅ Done |
| 02 | [Topic shell, tab routes and the Conteúdo tab](./02-topic-shell-tab-routes-and-content-tab.task.md) | 2 | Frontend | ✅ Done |
| 03 | [Ajustes tab](./03-settings-tab.task.md) | 2 | Frontend | ✅ Done |
| 04 | [Mídia and Subtópicos tabs and the topic actions menu](./04-media-and-subtopics-tabs-and-actions-menu.task.md) | 2 | Frontend | ✅ Done |
| 05 | [Move topic dialog and sibling reorder](./05-move-topic-dialog-and-sibling-reorder.task.md) | 3 | Frontend | ✅ Done |
| 06 | [Topic picker: switcher and prerequisites by title](./06-topic-picker-switcher-and-prerequisites.task.md) | 3 | Frontend | ✅ Done |
| 07 | [Media actions at phone width](./07-media-actions-at-phone-width.task.md) | 3 | Frontend | ☐ Open |
| 08 | [Start screen; the tree and detail split is removed](./08-start-screen-replaces-the-tree.task.md) | 4 | Frontend | ☐ Open |
| 09 | [Links that open the topic](./09-links-that-open-the-topic.task.md) | 5 | Frontend | ☐ Open |
| 10 | [Parity pass](./10-parity-pass.task.md) | 5 | Frontend | ☐ Open |

Dependency graph:

```
01 ──► 02 ──┬──► 03 ──► 06 ──┐
            │                ├──► 08 ──┐
            └──► 04 ──┬──► 05 ──┘        │
                      ├──► 07 ─────────┼──► 10
                      └──► 09 ─────────┘
```

**Recommended execution order:** `01` → `02` → `03` → `04` → `05` → `06` → `07` → `08` → `09` → `10`.
After `04`, tasks `05`, `06`, `07` and `09` are independent of each other and can run in
parallel. `08` is the only task that deletes the old screen and must come after `03`, `05` and
`06`, so that no PR leaves the operator without a capability.

Until `08`, the old tree page and the new topic pages live side by side at the same address
space; each task is intended to land as an independent PR with `make lint`, `make test-api`,
and `make test-web` passing.

---

## 6. Decisions recorded (from RFC 0029 "Resolved Decisions")

1. **One page per topic (proposal A)** — the tree stops being a permanent panel; the collapsible
   rail (B) is rejected and the tree-table overview (C) is deferred.
2. **Parity in purpose, not in layout** — every capability of today's screen is kept; RFC 0029
   *Capability parity* is the acceptance list and each row gets a test.
3. **Publishing lives in *Ajustes* only** — no quick *Publicar* button in the header; the tab is
   built as a list of sections because the owner plans to add per-topic presentation settings
   there later.
4. **A topic always opens on *Conteúdo*** — the base address never redirects to *Subtópicos* for
   a container topic, so one address always shows one tab.
5. **Archived topics are visible by default** — dimmed, as today, and listed after the live
   ones, with a toggle to hide them.
6. **Rows count subtopics, not media** — the list endpoint returns no media count and the
   milestone stays frontend-only.
7. **The storage browser and `aq-mcp` link to the topic** — both updated here;
   `scripts/mcp/tools/authoring.mjs` is the one file touched outside `apps/web`.
8. **The old tree is removed only after the move dialog exists** — phases are ordered so that no
   PR leaves the operator without a way to change a topic's parent.
9. **One list request, shared by every tab** — fetching a topic at a time is deferred until a
   tree is large enough to matter.
10. **The destination picker replaces cross-tree drag** — drag stays for sibling order; changing
    a parent is a dialog, which also works on touch.

---

## 7. Definition of Done (milestone level)

- [ ] All tasks marked Done with every acceptance box checked.
- [ ] All milestone-level acceptance criteria in §3 pass.
- [ ] `make lint`, `make test-api`, and `make test-web` pass green.
- [ ] Closeout note written at `./closeout-analysis.md`.
- [ ] RFC 0029 status set to `Implemented` in its header and
      `docs/product/RFCs/README.md`; deferred items remain backlog.
- [ ] No diff outside the scope declared in the guardrail.
