# Task 06 — Frontend: Start screen; the list and detail split is removed (Phase 4)

**Status:** 📝 Open
**Milestone:** [34 — Tasks backoffice redesign: one page per task](./milestone.md)
**RFC:** [RFC 0030](../../RFCs/0030-tasks-backoffice-redesign-one-page-per-task.md)
**Team:** Frontend Web
**Depends On:** [Task 03](./03-settings-tab-and-actions-menu.task.md), [Task 05](./05-topics-tab-and-stage-topics-picker.task.md)

## Summary

Replace the list and its editor pane with the start screen. `/admin/tasks` becomes the place where the operator chooses what to work on: a search over every task, a status filter, the tasks as rows that open the task and carry a menu, and *Nova tarefa*, which asks for a title and opens the task it creates. With every capability now living in the task pages, the list + detail split, the stage editor and the checkbox topic picker are deleted.

## Dependencies

- [Task 03](./03-settings-tab-and-actions-menu.task.md) — the rename dialog and the archive flow the row menu reuses, and the home of status.
- [Task 05](./05-topics-tab-and-stage-topics-picker.task.md) — stages and topic links have their new home.
- The shared archived toggle and its device store from [Task 01](./01-shared-backoffice-components-and-pattern.task.md), and the search rule of `topic-search`.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/app/(protected)/admin/tasks/page.tsx` and `__tests__/` — the page is rewritten and gets start-screen tests.
  - `apps/web/src/components/admin/tasks/**` — the start screen pieces, the task row, the new-task dialog.
  - `apps/web/src/components/tasks/stage-editor.tsx`, `task-topic-picker.tsx` and their tests — deleted.
  - `apps/web/src/components/admin/topics/topic-search.ts` — only if the accent-insensitive rule must be exported for reuse; its behaviour and test stay.
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts` — new keys added, keys no screen uses any more removed, in both.
- **Nothing is deleted that still has no home.** Before removing a piece of the old page, its row in RFC 0030 *Capability parity* must already work in the new screens.
- **The student components are not touched.** `student-task-card` and `student-task-detail` live in the same folder as the files deleted here and stay as they are.
- **Search and filter run on the loaded list** — one `GET /admin/tasks` per mount and one per write; no request per keystroke or per filter.
- **Archived tasks are visible by default**: dimmed, in a group after the live ones, hidden only by the toggle, whose stored choice is the one the topic screens use.
- **A row is a link plus a menu.** The title opens the task; nothing on a row needs a double click or a double tap.
- **Rows show title, status and last update only** (RFC 0030, R4), the status in the build's language and the date through the shared time helpers and the dictionary — never an ad-hoc `Intl` or `toLocaleString` call.
- **No task is created with a placeholder name.** The title is asked first and an empty one is refused before any request.
- **No *Continuar editando*** (RFC 0030, R3).
- **The `detail` breakpoint stays** in `globals.css` — other admin screens use it.
- **The address does not change.** `/admin/tasks` is still what the sidebar links to.
- **No backend change.** The screens call the existing admin task and topic routes through `useApiClient()`; `apps/api/**`, `packages/shared/**` and the generated API types stay untouched.
- **App Router conventions.** The admin task routes are client components; every dynamic route file declares the edge runtime, as the admin topic routes do. Add no server data fetching.
- **i18n.** No hardcoded user-facing strings under `apps/web/src/{app,components,hooks}/**`. Every label reads from the dictionary; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` must pass.
- **Design reference.** `docs/architecture/web/wireframe/project/ArenaQuest Admin Tarefas.html` and the topic pages in production; design tokens only.
- **Touch targets.** Every interactive control is at least 44 px in both dimensions at phone width.
- **No new dependency.** Dialogs, menus and drag use what `apps/web` already has.
- **File size.** No source file under `admin/tasks/` or `components/admin/tasks/` exceeds about 300 lines.

## Scope

In:
- The start screen: header, search, status filter, the task rows with their menu (*Renomear*, *Arquivar*), the archived group and toggle, *Nova tarefa*, and loading, error-with-retry, no-tasks and no-match states.
- A new task opens at its address as soon as it is created.
- Deleting the list + detail split, `stage-editor.tsx`, `task-topic-picker.tsx`, their tests and their dictionary keys.
- Start-screen tests: search, filter, row menu, archived group and toggle, create-and-open, the empty and failed states.

Out:
- Stage or linked-topic counts on rows.
- Bulk actions or a table overview.
- Any backend change.

## Acceptance Criteria

- [ ] `/admin/tasks` shows search, the status filter, the tasks and *Nova tarefa*; no editor pane remains at any width.
- [ ] Typing part of a title, in any case and without its accents, lists the task; choosing a status lists only tasks in it; a search with no match says so.
- [ ] Each row shows the title, the translated status and the last update, and its title opens `/admin/tasks/{id}`.
- [ ] *Renomear* from a row sends a `PATCH` with only `title`; *Arquivar* asks for confirmation and calls `DELETE` once.
- [ ] An archived task is dimmed and listed after the live ones; the toggle hides it and the choice survives a reload.
- [ ] *Nova tarefa* with a typed title sends `POST /admin/tasks` with that title and lands on `/admin/tasks/{newId}`; the text `Untitled task` no longer exists under `apps/web/src`.
- [ ] With no tasks at all the screen shows an empty state with *Nova tarefa*; a failed load shows an error with a retry.
- [ ] `stage-editor.tsx`, `task-topic-picker.tsx` and the inline double-click rename no longer exist, and no dictionary key is left without a user.
- [ ] At 390 px the screen has no horizontal scroll and every control is at least 44 px.
- [ ] No hardcoded user-facing string; new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [ ] Changed files lint clean; `make test-web` green.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; as `admin`, open `/admin/tasks`, search, filter by each status, open a task and come back.
2. Create a task and confirm it opens; rename and archive one from its row; hide and show archived, reload.
3. As `content_creator`, confirm the screen works the same.
4. Resize to 390 px; toggle `NEXT_PUBLIC_LANGUAGE`.
5. Search the code base for the removed components and for `Untitled task`; `make test-web` and `make lint`; run `check-i18n-coverage.js`.
6. `git diff --stat` confirms only scope-guardrail files changed.
