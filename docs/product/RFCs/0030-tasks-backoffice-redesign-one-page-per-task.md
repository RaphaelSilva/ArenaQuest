# RFC 0030: Tasks backoffice redesign: one page per task

**Date:** 2026-12-19
**Status:** Proposed
**Author:** raphaelsilva
**Revised:** 2026-12-19 (RFC 0029 merged and released; the status transitions and the absence of a publish gate checked against `admin-tasks.controller.ts`; the six Open Questions answered by the owner — R1–R6; design canvas added)
**Affected:**
- `apps/web/src/app/(protected)/admin/tasks/page.tsx` (becomes the *start* screen: search, status filter, the task list, *Nova tarefa*; the list + detail split is removed)
- `apps/web/src/app/(protected)/admin/tasks/[id]/layout.tsx` (new — the task shell: path, title, status, actions menu, tab bar; loads the task once for every tab)
- `apps/web/src/app/(protected)/admin/tasks/[id]/page.tsx` (today a second, unlinked copy of the editor; becomes the *Conteúdo* tab: title and description)
- `apps/web/src/app/(protected)/admin/tasks/[id]/stages/page.tsx` (new — the *Etapas* tab)
- `apps/web/src/app/(protected)/admin/tasks/[id]/topics/page.tsx` (new — the *Tópicos* tab: linked topics)
- `apps/web/src/app/(protected)/admin/tasks/[id]/settings/page.tsx` (new — the *Ajustes* tab: status, task id, archive)
- `apps/web/src/context/admin-task-context.tsx` (new — the task detail, the topic list and `refresh`, shared by the shell and the tabs)
- `apps/web/src/components/admin/tasks/*` (new — the start screen, the shell, the tab forms, the stage list and row)
- `apps/web/src/components/tasks/stage-editor.tsx`, `task-topic-picker.tsx` (replaced by the pieces above; their hardcoded English strings go to the dictionaries)
- `apps/web/src/components/admin/topics/*` (the pieces M33 built that are not topic-specific move to a shared place — §6)
- `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts` (new strings, identical keys)
- `docs/architecture/web/design-system-spec.md` (new section: the backoffice *start screen + one page per item* pattern, the rule for the next menus — §6)

---

> **Proposed, awaiting the owner's approval.** This document carries the principle of RFC 0029 to
> the *Tarefas* menu. Its open questions were answered on 2026-12-19 (*Resolved Decisions*); the
> milestone and the task files are written only after approval.
>
> **Builds on RFC 0029 / M33**, merged into `main` (PR #103) and released to production on
> 2026-12-19. Every component this RFC reuses (`ActionMenu`, `TopicPicker`, the tab bar, the
> unsaved-changes guard, the dialogs) is on `main`.

## Summary

Apply to the admin *Tarefas* screen the shape RFC 0029 gave to *Tópicos*: **a start screen where
the operator picks a task, and one page per task** — `/admin/tasks/{id}` — whose body is four
tabs: *Conteúdo*, *Etapas*, *Tópicos* and *Ajustes*. The list stops sharing the window with the
editor, every task and tab gets an address, and every control works at 390 px. The two backoffice
menus end up with the same header, tabs, menus, dialogs and save behaviour, built from the same
components. Nothing the operator can do today is lost (§ *Capability parity*), and no API route,
schema or permission changes.

## Motivation

The product owner, 2026-12-19, in substance: *now that Tópicos changed, Tarefas should be
harmonised with it; today it is displayed badly and can be much better — the same idea, the same
principle, with an improved and standardised visual identity.*

| Case today | What the operator meets | Covered by this RFC? |
|---|---|---|
| Opening the screen on a phone or a laptop | Under the `detail` breakpoint (1500 px) the list and the editor hide each other | Yes — one screen per job |
| Editing a task | One long column: title, description, linked topics, stages, status — five cards and one *Salvar* that covers only the first | Yes — a tab per job, each with its own save rule stated |
| Renaming a task from the list | Double click or double tap on the title | Yes — a row menu, as in *Tópicos* |
| Creating a task | A task named *Untitled task* is created at once and must be renamed | Yes — a dialog asks for the title first |
| Finding a task among many | No search, no filter; one flat list in creation order | Yes — search and a status filter |
| Linking topics | A two-column grid of checkboxes with every topic, no search, no hierarchy | Yes — picked by title with the path shown |
| Sending a colleague to a task | The list selects in component state; a second page at `/admin/tasks/{id}` exists but nothing links to it | Yes — one address per task and tab |
| Reading the screen in Portuguese | Stage labels, the empty picker and several aria-labels are hardcoded English; status badges show the raw `draft` / `published` | Yes — everything through the dictionaries |
| Moving between *Tópicos* and *Tarefas* | Two unrelated layouts and two sets of controls for the same gestures | Yes — the same components |

## Goals & Non-Goals

**Goals**
- A start screen at `/admin/tasks`: search, a status filter, the task list, *Nova tarefa*.
- A page per task with four tabs, each addressable, usable at 390 px with 44 px touch targets.
- **Full capability parity** with the current screen (§ *Capability parity*), enforced by tests.
- The same visual identity and interaction rules as the topic pages, from shared components.
- The 525-line page and its unlinked duplicate replaced by components small enough to test.
- No hardcoded user-facing string left in the task backoffice.

**Non-Goals**
- No API, migration or permission change. Who may publish a task is carried over as it is today.
- No change to the student task pages (`/tasks`, `student-task-detail`).
- No new task capability: no stage descriptions, due dates, assignment, duplication or bulk actions.
- No stage count or linked-topic count on list rows — `GET /admin/tasks` returns neither, and
  adding them is an API change this RFC does not make (same reasoning as RFC 0029, R6).
- No change to the status rules. The API's transitions are kept as they are (*Current State*),
  including *archived → draft*, which is how an archived task comes back today.

## Current State (for reference)

- **List + detail** — `apps/web/src/app/(protected)/admin/tasks/page.tsx` (525 lines), one client
  component: the list on the left (title, raw status badge, *Arquivar*), the editor on the right;
  under the `detail` breakpoint each hides the other on `selectedId`.
- **A second editor** — `admin/tasks/[id]/page.tsx` (251 lines) renders the same form as a
  standalone page. Nothing in the app links to it; the two copies have drifted apart in styling.
- **Create** — `client.adminTasks.create({ title: 'Untitled task' })`, selected immediately.
- **Rename** — double click / double tap on the list title, or the title field of the form.
- **Detail form** — title and description (Markdown textarea with an always-on preview below it)
  saved by one *Salvar*; **everything else saves at once**: linked topics
  (`POST /admin/tasks/{id}/topics`), stages, status.
- **Stages** — `components/tasks/stage-editor.tsx` (252 lines): add (*Stage N*), rename inline,
  ▲▼ reorder (`reorderStages`), delete, and a per-stage topic list (`setStageTopics`).
- **Linked topics** — `components/tasks/task-topic-picker.tsx`: checkboxes over
  `GET /admin/topics`; drafts are offered only while the task is a draft.
- **Status** — three buttons (*Mover para rascunho*, *Publicar*, *Arquivar*) sending
  `PATCH { status }`. A refused publish answers `TASK_NOT_PUBLISHABLE` with reasons (`NO_STAGES`,
  `LINKED_TOPIC_NOT_PUBLISHED`), shown as a list; `INVALID_TRANSITION` has its own message.
  Archiving from the list goes through `DELETE /admin/tasks/{id}` with a confirmation.
- **The transitions the API accepts** (`AdminTasksController.checkTransition`): *draft →
  published*, *draft → archived*, *published → archived*, *archived → draft*. Nothing else. The
  screen offers *Mover para rascunho* on a **published** task too, which the API always refuses
  with `INVALID_TRANSITION` — a published task goes back to draft only through archived.
- **Data** — `GET /admin/tasks` (optional `?status=`) returns id, title, description, status,
  author and dates; `GET /admin/tasks/{id}` adds `stages`, `taskTopicIds`, `stageTopicIds`.
- **Access** — `admin` and `content_creator`; anyone else is sent to the dashboard. **A content
  creator can publish a task**: neither the admin router nor `AdminTasksController.update` checks
  the role on the publish transition, unlike topics and events. It stays so (R2).
- **Tests** — the stage editor and the topic picker have component tests; the two pages have none.

## Proposed Design

Mock-ups of every screen named below (T1–T6, desktop and 390 px): the design canvas linked in
*References*.

### 1. Routes

| Route | Screen |
|---|---|
| `/admin/tasks` | Start: pick a task |
| `/admin/tasks/{id}` | Task · *Conteúdo* |
| `/admin/tasks/{id}/stages` | Task · *Etapas* |
| `/admin/tasks/{id}/topics` | Task · *Tópicos* |
| `/admin/tasks/{id}/settings` | Task · *Ajustes* |

Tabs are route links, as in the topic pages. The base address is always *Conteúdo*. An unknown id
renders the not-found state with a link back to the start screen. Every route keeps today's guard.

### 2. Data: one task, shared

`admin/tasks/[id]/layout.tsx` loads `adminTasks.getById(id)` and `adminTopics.list()` once and
exposes `{ task, topics, loading, error, refresh }` through `AdminTaskContext`. Switching tabs
issues no request; every write calls `refresh`. The start screen calls `adminTasks.list()`.

### 3. Start screen (`/admin/tasks`)

- **Search** by title over the loaded list, ignoring case and accents (`topic-search`'s rule).
- **Status filter** — *Todas*, *Rascunho*, *Publicada*, *Arquivada*, applied to the loaded list.
- **The list** — one row per task: title (a link that opens it), translated status badge, last
  update, and a ⋯ menu with *Renomear* and *Arquivar*. Archived tasks sit dimmed in a group after
  the live ones under the *Mostrar arquivados* toggle, sharing the rule of the topic screens.
- **Nova tarefa** — a dialog that asks for the title; on success it opens the new task.
- Loading, error-with-retry and empty states.

### 4. Task shell

- **Path** — `Tarefas / {title}`; on a phone, one back link to the start screen.
- **Title + status badge**, the badge translated.
- **Actions menu (⋯)** — *Renomear*, *Arquivar*, *Copiar ID* — the shared `ActionMenu`.
- **Tab bar** — *Conteúdo*, *Etapas*, *Tópicos*, *Ajustes*, in that order.

### 5. Tabs

**Conteúdo** — title and description, with the *Escrever* / *Visualizar* toggle of the topic page
in place of the always-on preview. Its own *Salvar*, the *Alterações não salvas* indicator, the
sticky save bar on a phone and the unsaved-changes guard — the one tab that holds typed state.

**Etapas** — the ordered stage list: position, label, number of linked topics and a ⋯ menu
(*Renomear*, *Mover para cima / baixo*, *Tópicos da etapa…*, *Excluir* with confirmation); drag
reorders on a desktop. *Nova etapa* asks for the label instead of creating *Stage N*. Each write
saves at once, as today.

**Tópicos** — the topics linked to the task as chips with their path, a remove control per chip
and *Adicionar tópico*, which opens the shared `TopicPicker`; topics already linked are not
offered, and drafts are offered only while the task is a draft, as today. The same picker serves
*Tópicos da etapa…* in a dialog. Each change saves at once, as today.

**Ajustes** — sections, as in the topic page: **Status**, offering only the transitions the API
accepts from the current status (a draft: *Publicar*; an archived task: *Mover para rascunho*; a
published task has only *Arquivar*, with a line saying it returns to draft through archived), and
the *Não é possível publicar* reasons shown inline; **ID da tarefa** with a copy button;
**Arquivar** with its confirmation.

### 6. Shared components

RFC 0029 put its pieces under `components/admin/topics/`. The ones that know nothing about a topic
move to `components/admin/shared/` and both menus import them from there:
`ConfirmDialog`, `Toast` / `useToast`, `SettingsSection`, the id-copy section, the *Escrever /
Visualizar* field, the sticky save bar, `ShowArchivedToggle` + `device-store`, the not-found
state, and a tab bar that takes its tab table as a prop. `ActionMenu`, `TopicPicker` and
`useUnsavedChangesGuard` are already generic. The move is a rename with no behaviour change and
is its own first phase, so the topic tests prove it.

**The pattern becomes the rule for the next backoffice menus** (R6). The same phase adds a section
to `docs/architecture/web/design-system-spec.md` — *Backoffice: start screen + one page per item*
— stating, with the shared component for each: a start screen with search and a list whose rows
are a link plus a ⋯ menu; one addressable page per item with path, title, status and actions
menu; route tabs, the base address always the first tab; a tab that holds typed state has its own
*Salvar*, the unsaved indicator and the navigation guard, and every other write saves at once and
says so; archived items dimmed, after the live ones, under one toggle; dialogs full screen under
640 px; every control at least 44 px on a phone. This RFC applies it to *Tarefas* only; events,
users and the other menus adopt it through their own RFCs.

### 7. Capability parity

| # | Today | After |
|---|---|---|
| 1 | See every task with its status | Start screen list, with search and a status filter |
| 2 | Create a task | *Nova tarefa* (asks for the title) |
| 3 | Rename a task inline (double click / tap) | *Renomear* in the row menu and the actions menu |
| 4 | Rename a task in the form | Title field in *Conteúdo* |
| 5 | Edit the Markdown description, with a preview | *Conteúdo*, *Escrever* / *Visualizar* |
| 6 | Link and unlink topics; drafts only while the task is a draft | *Tópicos* |
| 7 | Add a stage | *Nova etapa* in *Etapas* |
| 8 | Rename a stage | *Renomear* in the stage menu |
| 9 | Reorder stages (▲▼) | Drag, or *Mover para cima / baixo* |
| 10 | Delete a stage | *Excluir* in the stage menu, with confirmation |
| 11 | Link topics to a stage | *Tópicos da etapa…* |
| 12 | Publish; see why a publish is refused | *Ajustes* → Status, reasons inline |
| 13 | Move an archived task back to draft (the button shown on a published task is always refused and is not carried over) | *Ajustes* → Status |
| 14 | Archive (list button with confirm; status button) | *Arquivar* in the row menu, the actions menu and *Ajustes* |
| 15 | Read the task id | *Ajustes* and *Copiar ID* |
| 16 | Open a task at `/admin/tasks/{id}` | Same address, now the shell |

## Alternatives Considered

1. **Restyle the list + detail split without changing its shape.** Cheapest, but the two panes
   keep competing under 1500 px and the two menus stay different. **Rejected**: it is what RFC
   0029 already rejected for topics.
2. **One page per task without tabs** (a single long form, as `[id]/page.tsx` is today). A task
   holds less than a topic, so it fits — but the mixed save model stays (one *Salvar* among
   sections that save at once) and the phone scroll is long. **Rejected** by the owner (R1).
3. **A slide-over editor above the list.** Good for quick edits, weak for stages with their own
   topic lists. **Rejected** for the same reasons as RFC 0029, *Alternatives §2*.

## Implementation Plan

About 4 dev days, frontend only. Each phase leaves the screen working.

### Phase 1 — Shared components and the written pattern (~0.5 d)
Move the non-topic pieces of M33 to `components/admin/shared/` (§6); no visual change; topic tests
green. Add the backoffice pattern section to `design-system-spec.md`.

### Phase 2 — Task shell, *Conteúdo* and *Ajustes* (~1.5 d)
`AdminTaskContext`, the `[id]` layout and tab bar, the two tabs, the actions menu. The old list
links each row to the new address and keeps working beside it.

### Phase 3 — *Etapas* and *Tópicos* (~1 d)
The stage list with its menu, reorder and per-stage topics; linked topics through `TopicPicker`.

### Phase 4 — Start screen and parity pass (~1 d)
The new `/admin/tasks`; the list + detail split, `stage-editor.tsx` and `task-topic-picker.tsx`
are deleted; one test per parity row; a browser run at 390 px and 1280 px.

## Tradeoffs & Risks

| Risk | Mitigation |
|---|---|
| A task is small; four tabs may feel heavy | Decided (R1): the same four-tab shape as a topic, so the two menus read alike |
| Two save models on one page (*Conteúdo* has *Salvar*; the rest saves at once) | Stated per tab; only *Conteúdo* shows unsaved state and guards navigation |
| Moving M33's components touches files that were just reviewed | A rename-only phase, proven by the existing topic tests |
| A parity row is dropped | The parity table is the acceptance list, one named test per row |

## Success Criteria

- Every row of *Capability parity* passes its test.
- At 390 px: creating a task, adding and reordering stages, linking a topic and publishing are
  each completed with no horizontal page scroll and with controls of at least 44 px.
- `/admin/tasks/{id}` and its three sibling routes reopen on the same task and tab after a reload.
- No hardcoded user-facing string remains under the task backoffice; `check-i18n-coverage.js` passes.
- A topic page and a task page side by side show the same header, tab bar, menus and dialogs.
- `apps/api/**` and `packages/shared/**` are unchanged.

## Open Questions

None. The six questions this RFC opened with are answered below.

### Resolved Decisions

- **R1 — Four tabs.** *Conteúdo*, *Etapas*, *Tópicos*, *Ajustes*, the same shape as a topic page;
  the tabless page is rejected (product owner, 2026-12-19).
- **R2 — Who publishes a task is not changed.** A content creator publishes tasks today and keeps
  doing so; this RFC stays frontend-only. Aligning tasks with the admin-only publish of topics and
  events is not planned here (product owner, 2026-12-19).
- **R3 — No *Continuar editando* on the task start screen.** The list is flat, searchable and
  filterable (product owner, 2026-12-19).
- **R4 — Rows show title, status and last update only.** No stage or linked-topic count, so the
  list endpoint is not touched (product owner, 2026-12-19).
- **R5 — The RFC carries its own design**, as RFC 0029 did: the canvas in *References*, T1–T6
  (product owner, 2026-12-19).
- **R6 — A shared folder, and the pattern as the rule for the next menus.** The non-topic pieces
  move to `components/admin/shared/`, and the pattern is written into `design-system-spec.md`
  (§6) (product owner, 2026-12-19).

## References

- Design canvas (T1–T6, desktop and 390 px): [`docs/architecture/web/wireframe/project/ArenaQuest Admin Tarefas.html`](../../architecture/web/wireframe/project/ArenaQuest%20Admin%20Tarefas.html)
- Relevant code: `apps/web/src/app/(protected)/admin/tasks/page.tsx`, `admin/tasks/[id]/page.tsx`,
  `apps/web/src/components/tasks/stage-editor.tsx`, `task-topic-picker.tsx`,
  `apps/web/src/lib/admin-tasks-api.ts`, `apps/api/src/routes/admin/tasks.ts`
- Related RFCs: RFC 0029 (topics backoffice, one page per topic — the pattern and the components;
  PR #103, merged), RFC 0028 (catalog topic page tabs)
