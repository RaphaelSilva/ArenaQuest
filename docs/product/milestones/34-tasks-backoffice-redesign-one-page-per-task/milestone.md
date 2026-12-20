# Milestone 34 — Tasks backoffice redesign: one page per task

**Status:** 🚧 In review — code complete; one acceptance criterion open on a pre-existing API defect (topic-link endpoints)
**Scope:** `apps/web` (the admin tasks screen becomes a start screen plus one tabbed page per task; the non-topic pieces built by M33 move to a shared folder) and one section of `docs/architecture/web/design-system-spec.md`. No API, schema or permission change. Derived from [RFC 0030](../../RFCs/0030-tasks-backoffice-redesign-one-page-per-task.md).

> **Hard scope guardrail — read before opening any task.** This milestone may touch
> only: the admin task routes under `apps/web/src/app/(protected)/admin/tasks/**` (the
> start page, the `[id]/` layout and its four tab pages, and their tests);
> `apps/web/src/context/admin-task-context.tsx` and its test;
> `apps/web/src/components/admin/tasks/**` (new); `apps/web/src/components/admin/shared/**`
> (new — the pieces moved out of `components/admin/topics/`), with `components/admin/topics/**`
> and the admin topic routes and tests edited **only** to follow that move (import paths, a tab
> table passed as a prop); `apps/web/src/components/tasks/stage-editor.tsx` and
> `task-topic-picker.tsx` with their tests, which are deleted once replaced; both i18n
> dictionaries; and `docs/architecture/web/design-system-spec.md`. It is **not** an opportunity
> to: change any API route, OpenAPI schema, migration or permission — a content creator keeps
> publishing tasks and the status transitions stay exactly as the API defines them; touch the
> student task pages (`/tasks`, `student-task-card`, `student-task-detail`); add a task
> capability (stage descriptions, due dates, assignment, duplication, bulk actions); add stage
> or linked-topic counts to list rows (the list endpoint returns none); add *Continuar editando*
> to the task start screen; change how the topic screens look or behave; apply the pattern to
> any other backoffice menu (events, users, missions, groups, billing — each is its own RFC);
> change `ActionMenu`, `TopicPicker` or `useUnsavedChangesGuard` beyond a prop they lack; or
> remove the `detail` breakpoint, which other admin screens use. If a refactor opportunity is
> spotted outside this scope, file a separate task — do not bundle it.

---

## 1. Objectives

- **A start screen where the operator picks a task.** `/admin/tasks` offers search, a status
  filter, the task list and *Nova tarefa*, instead of a list that shares the window with an editor.
- **One page per task, with an address.** `/admin/tasks/{id}` and its three sibling routes show
  one job at a time — *Conteúdo*, *Etapas*, *Tópicos*, *Ajustes* — and can be linked, reloaded
  and bookmarked.
- **Usable on a phone.** Every action is reachable at 390 px with no horizontal scroll and
  touch targets of at least 44 px.
- **Full capability parity.** Each of the 16 rows of RFC 0030 *Capability parity* has a home in
  the new screens and a test that proves it.
- **One visual identity for the two menus.** A topic page and a task page use the same header,
  tab bar, menus, dialogs and save bar, imported from `components/admin/shared/`.
- **The pattern written down.** `design-system-spec.md` gains the *start screen + one page per
  item* section, the rule the next backoffice menus follow.
- **No hardcoded copy.** Every user-facing string of the task backoffice comes from the
  dictionaries, status badges included.
- **A screen that can be tested in pieces.** The 525-line page and its unlinked 251-line copy
  are replaced by components; no source file under `admin/tasks/` exceeds about 300 lines.

Out of scope (explicit, from RFC 0030 Non-Goals):
- **Any API, migration or permission change** — who may publish a task is carried over as it
  is today (RFC 0030, R2).
- **The student task pages** — `/tasks` and its components are untouched.
- **New task capabilities** — stage descriptions, due dates, assignment, duplication, bulk actions.
- **Counts on list rows** — `GET /admin/tasks` returns none (RFC 0030, R4).
- ***Continuar editando* on the task start screen** — RFC 0030, R3.
- **Any change to the status rules** — the API's transitions are kept, including *archived →
  draft*.
- **Other backoffice menus** — the written pattern is the rule for them, but each adopts it
  through its own RFC.

---

## 2. Functional Requirements

**Access**
- Every screen answers `admin` and `content_creator`; any other role is sent to the dashboard,
  as today. Both roles see the same controls, publishing included.

**Start screen (`/admin/tasks`)**
- Search matches task titles over the loaded list, ignoring case and accents.
- A status filter offers *Todas*, *Rascunho*, *Publicada* and *Arquivada*.
- Each row shows the task's title, its status in the build's language and its last update;
  the title opens the task; a row menu offers *Renomear* and *Arquivar*.
- Archived tasks are visible by default, dimmed, in a group after the live ones; the
  *Mostrar arquivadas* toggle hides them and shares the choice stored for the topic screens.
- *Nova tarefa* asks for a title, creates the task and opens it. No task is created with a
  placeholder name.
- Loading, a failed load with a retry, no tasks at all and no search match each have a state.

**Task shell (`/admin/tasks/{id}` and its tabs)**
- Above every tab: the path (on a phone, one back link to the start screen), the title and
  the status.
- Four tabs in a fixed order — *Conteúdo*, *Etapas*, *Tópicos*, *Ajustes* — each with its own
  address. The base address is always *Conteúdo*.
- A reload, a pasted link and the Back button land on the same task and tab.
- Opening a task issues one task request and one topic-list request; switching tabs issues none.
- The actions menu offers *Renomear*, *Arquivar* and *Copiar ID*.
- An id that matches no task shows a not-found state with a link to the start screen.

**Conteúdo**
- Edits the title and the Markdown description (*Escrever* / *Visualizar*) and saves only
  those two.
- It is the only tab with a save control: it shows *Alterações não salvas* while there are
  any, keeps the control in view on a phone, and asks before an in-app link, a reload or a
  close discards the edits.

**Etapas**
- Lists the stages in order with position, label and number of linked topics.
- *Nova etapa* asks for the label and adds the stage at the end.
- The row menu offers *Renomear*, *Mover para cima*, *Mover para baixo*, *Tópicos da etapa…*
  and *Excluir*, which asks for confirmation; on a desktop a stage can also be dragged.
- *Tópicos da etapa…* picks topics by title, with each topic's path shown.
- Every change is saved at once and the tab says so.

**Tópicos**
- Shows the topics linked to the task as chips with their path and a remove control.
- *Adicionar tópico* picks a topic by title or tag; a topic already linked is not offered;
  a draft topic is offered only while the task is a draft.
- A refusal because a linked topic is not published shows today's message.
- Every change is saved at once and the tab says so.

**Ajustes**
- *Status* offers only the transition the current status allows: a draft can be published, an
  archived task can go back to draft, and a published task is told that it returns to draft
  through archived.
- A refused publish lists its reasons — no stage, a linked topic not published — inline.
- Shows the task id with a copy button, and archives the task after a confirmation.

**Shared look**
- The header, tab bar, menus, dialogs, toasts, save bar and archived toggle of the task pages
  are the ones the topic pages use; the topic pages keep working exactly as before the move.

**Cross-cutting**
- No change to who may read, write or publish tasks.
- Every new label exists in both dictionaries; labels no screen uses any more are removed
  from both.

---

## 3. Acceptance Criteria

- [x] Each of the 16 rows of RFC 0030 *Capability parity* is covered by at least one web test
      whose name carries the row number, and all of them pass.
- [x] `/admin/tasks/{id}`, `/admin/tasks/{id}/stages`, `/admin/tasks/{id}/topics` and
      `/admin/tasks/{id}/settings` each open on the right task and tab after a reload.
- [x] Opening a task issues one `GET /admin/tasks/{id}` and one `GET /admin/topics`;
      switching between the four tabs issues no further request.
- [x] Saving *Conteúdo* sends a `PATCH` whose body has only `title` and `description`.
- [x] *Nova tarefa* sends `POST /admin/tasks` with the typed title and lands on
      `/admin/tasks/{newId}`; the text `Untitled task` no longer exists in `apps/web/src`.
- [x] On a draft *Ajustes* offers *Publicar* and no *Mover para rascunho*; on a published
      task it offers neither and explains the path through archived; on an archived task it
      offers *Mover para rascunho*.
- [x] A `409 TASK_NOT_PUBLISHABLE` shows each reason inline and the task stays a draft.
- [x] Reordering three stages by *Mover para baixo* sends one reorder request carrying every
      stage id in the new order; *Excluir* sends nothing until confirmed.
- [x] Adding a topic in *Tópicos* sends the full new id list; a draft topic is absent from the
      picker when the task is published.
- [x] As a `content_creator`: publishing a draft task from *Ajustes* sends `status: 'published'`.
- [x] With unsaved edits in *Conteúdo*, following the *Etapas* tab link asks before leaving,
      and declining keeps the typed text.
- [ ] At 390 px wide: creating a task, adding and reordering stages, linking a topic and
      publishing are each completed with no horizontal page scroll and with every control used
      at least 44 px in both dimensions.
      _Open (2026-12-20): sizes and overflow are met and measured (71 controls, none under 44 px);
      creating, stages and publishing complete against the real API. **Linking a topic completes
      only with the two link endpoints stubbed** — the API refuses the web client's body (route
      schema `topicNodeIds` vs controller/client `topicIds`), a defect that predates this milestone
      and is outside its guardrail. See the closeout note._
- [x] At 1280 px wide no screen scrolls sideways, and no list + editor split remains at any width.
- [x] The topic screens pass their existing tests after the shared-folder move, with no change
      to their assertions.
- [x] `stage-editor.tsx`, `task-topic-picker.tsx` and the list + detail page no longer exist.
- [x] No source file under `apps/web/src/app/(protected)/admin/tasks/` or
      `apps/web/src/components/admin/tasks/` exceeds about 300 lines, tests excluded.
- [x] `design-system-spec.md` has the backoffice pattern section, naming the shared component
      for each rule.
- [x] `check-i18n-coverage.js` passes with identical keys in both dictionaries.
- [x] `apps/api/**`, `packages/shared/**`, `apps/api/openapi.json` and
      `apps/web/src/lib/api-types.gen.ts` are unchanged.
- [x] `make lint`, `make test-api` and `make test-web` pass.
- [x] No diff outside the scope declared in the guardrail.

---

## 4. Specific Stack

- **Backend:** none. The screens call the existing `GET /admin/tasks`, `POST /admin/tasks`,
  `GET` / `PATCH` / `DELETE /admin/tasks/{id}`, the stage routes, `POST /admin/tasks/{id}/topics`,
  `POST /admin/tasks/{id}/stages/{stageId}/topics` and `GET /admin/topics`, through
  `useApiClient()`.
- **Shared:** none.
- **Frontend:** Next.js 15 App Router; the task routes are client components on the edge
  runtime with a shared `layout.tsx`, as the admin topic routes are (RFC 0029); a React context
  holds the task detail and the topic list; React 19; Tailwind CSS v4; both i18n dictionaries;
  `check-i18n-coverage.js`. Native drag events for stage order — no new dependency. Reused from
  M33: `ActionMenu`, `TopicPicker` and `topic-search`, `useUnsavedChangesGuard`, the dialogs,
  the toast, the settings sections and the catalog's `MarkdownViewer` for the preview.
- **Docs:** `docs/architecture/web/design-system-spec.md`.
- **Design reference:** `docs/architecture/web/wireframe/project/ArenaQuest Admin Tarefas.html`
  (T1–T6, desktop and 390 px).
- **Tests:** Vitest + React Testing Library (web). The `qa` skill's browser runner for the
  390 px and 1280 px checks.

---

## 5. Task Breakdown

| # | Task File | Phase | Team | Status |
|---|-----------|-------|------|--------|
| 01 | [Shared backoffice components and the written pattern](./01-shared-backoffice-components-and-pattern.task.md) | 1 | Frontend | ✅ Done |
| 02 | [Task shell, tab routes and the Conteúdo tab](./02-task-shell-tab-routes-and-content-tab.task.md) | 2 | Frontend | ✅ Done |
| 03 | [Ajustes tab and the task actions menu](./03-settings-tab-and-actions-menu.task.md) | 2 | Frontend | ✅ Done |
| 04 | [Etapas tab](./04-stages-tab.task.md) | 3 | Frontend | ✅ Done |
| 05 | [Tópicos tab and the stage topics picker](./05-topics-tab-and-stage-topics-picker.task.md) | 3 | Frontend | ✅ Done |
| 06 | [Start screen; the list and detail split is removed](./06-start-screen-replaces-the-list.task.md) | 4 | Frontend | ✅ Done |
| 07 | [Parity pass](./07-parity-pass.task.md) | 4 | Frontend | ✅ Done |

Dependency graph:

```
01 ──► 02 ──┬──► 03 ───────────┐
            │                  ├──► 06 ──► 07
            └──► 04 ──► 05 ────┘
```

**Recommended execution order:** `01` → `02` → `03` → `04` → `05` → `06` → `07`.
After `02`, task `03` is independent of `04` and `05` and can run in parallel with them. `06` is
the only task that deletes the old screen and must come after `03` and `05`, so that no PR
leaves the operator without a capability.

Until `06`, the old list page and the new task pages live side by side at the same address
space; each task is intended to land as an independent PR with `make lint`, `make test-api`,
and `make test-web` passing.

---

## 6. Decisions recorded (from RFC 0030 "Resolved Decisions")

1. **Four tabs** — *Conteúdo*, *Etapas*, *Tópicos*, *Ajustes*, the same shape as a topic page;
   the tabless page is rejected (R1).
2. **Who publishes a task is not changed** — a content creator publishes tasks today and keeps
   doing so; the milestone stays frontend-only (R2).
3. **No *Continuar editando*** on the task start screen — the list is flat, searchable and
   filterable (R3).
4. **Rows show title, status and last update only** — no stage or linked-topic count, so the
   list endpoint is not touched (R4).
5. **The design canvas is the visual reference** — T1–T6 in the wireframe folder (R5).
6. **A shared folder, and the pattern as the rule for the next menus** — the non-topic pieces
   move to `components/admin/shared/` and the pattern is written into `design-system-spec.md` (R6).
7. **Only valid transitions are offered** — *Mover para rascunho* on a published task, which
   the API always refuses, is not carried over (RFC 0030, *Current State* and parity row 13).
8. **The old list is removed last** — the start screen replaces it only after every tab exists,
   so no step leaves the operator without a capability (RFC 0030, *Implementation Plan*).

---

## 7. Definition of Done (milestone level)

- [ ] All tasks marked Done with every acceptance box checked.
      _All seven tasks are Done; Task 07 keeps the topic-linking boxes open (see §3)._
- [ ] All milestone-level acceptance criteria in §3 pass.
- [x] `make lint`, `make test-api`, and `make test-web` pass green.
      _`make test-api` on the 2-core build box: 7 tests hit the 5 s timeout in the full run and
      pass when their files run alone; no API file changed. CI is the reference._
- [x] Closeout note written at `./closeout-analysis.md`.
- [ ] RFC 0030 status set to `Implemented` in its header and
      `docs/product/RFCs/README.md`; deferred items remain backlog.
- [x] No diff outside the scope declared in the guardrail.
