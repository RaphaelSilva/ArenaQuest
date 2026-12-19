# Task 04 — Frontend: Etapas tab (Phase 3)

**Status:** 📝 Open
**Milestone:** [34 — Tasks backoffice redesign: one page per task](./milestone.md)
**RFC:** [RFC 0030](../../RFCs/0030-tasks-backoffice-redesign-one-page-per-task.md)
**Team:** Frontend Web
**Depends On:** [Task 02](./02-task-shell-tab-routes-and-content-tab.task.md)

## Summary

Add the *Etapas* tab at `/admin/tasks/{id}/stages`: the ordered list of a task's stages, each with its position, its label and the number of topics linked to it. *Nova etapa* asks for a label instead of creating *Stage N*; a row menu renames, moves up, moves down and deletes a stage, and on a desktop a stage can also be dragged to a new place. Every change is saved at once. This replaces the stage part of today's stage editor, whose remaining job — a stage's own topics — arrives with Task 05.

## Dependencies

- [Task 02](./02-task-shell-tab-routes-and-content-tab.task.md) — the shell, the tab bar and the task context.
- `ActionMenu` and the shared confirm dialog and toast.
- Existing `client.adminTasks.createStage`, `updateStage`, `deleteStage` and `reorderStages`, and the behaviour of `components/tasks/stage-editor.tsx` with its test.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/app/(protected)/admin/tasks/[id]/stages/page.tsx` (new) and its tests.
  - `apps/web/src/components/admin/tasks/**` — the stage list and row, the stage label dialog, the tab table entry.
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts`.
- **`stage-editor.tsx` is not modified.** The old list page still mounts it until Task 06 deletes both.
- **A reorder sends the whole order.** One request carrying every stage id of the task in the new order, as today, whether it came from the menu or from a drag.
- **Reordering works without a pointer.** The menu items are the keyboard and touch path; dragging is an addition on a desktop, with native drag events. The first stage cannot move up and the last cannot move down.
- **A failed write is recoverable.** The list returns to the server's order and the operator is told why.
- **Deleting asks first**, and the confirmation names the stage.
- **A label is required.** An empty label is refused before any request, on create and on rename.
- **The linked-topic count is read from the task detail already loaded**; no request per stage.
- **The tab holds no typed state** outside its dialogs and says that changes are saved at once.
- **No backend change.** The screens call the existing admin task and topic routes through `useApiClient()`; `apps/api/**`, `packages/shared/**` and the generated API types stay untouched.
- **App Router conventions.** The admin task routes are client components; every dynamic route file declares the edge runtime, as the admin topic routes do. Add no server data fetching.
- **i18n.** No hardcoded user-facing strings under `apps/web/src/{app,components,hooks}/**`. Every label reads from the dictionary; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` must pass.
- **Design reference.** `docs/architecture/web/wireframe/project/ArenaQuest Admin Tarefas.html` and the topic pages in production; design tokens only.
- **Touch targets.** Every interactive control is at least 44 px in both dimensions at phone width.
- **No new dependency.** Dialogs, menus and drag use what `apps/web` already has.
- **File size.** No source file under `admin/tasks/` or `components/admin/tasks/` exceeds about 300 lines.

## Scope

In:
- The *Etapas* route and its entry in the tab bar, second in the order.
- The stage list with position, label and linked-topic count; an empty state with *Nova etapa*.
- *Nova etapa* and *Renomear* through one label dialog; *Mover para cima / baixo*; *Excluir* with confirmation; drag reordering on a desktop.
- Dictionary keys and tests for each request, the bounds of the reorder, the delete confirmation and a failed write.

Out:
- *Tópicos da etapa…* — Task 05 adds it to the same row menu.
- Stage descriptions or any new stage field.
- Any backend change.

## Acceptance Criteria

- [ ] `/admin/tasks/{id}/stages` opens the tab after a reload; the tab bar reads *Conteúdo*, *Etapas*, then the tabs that exist.
- [ ] The list shows the stages in their order with position, label and linked-topic count; a task with no stage shows the empty state.
- [ ] *Nova etapa* with a typed label sends one create request with that label and the stage appears last; no stage is created with a generated name.
- [ ] *Renomear* sends one update with the trimmed label.
- [ ] With three stages, *Mover para baixo* on the first sends one reorder request carrying all three ids in the new order; the first stage is not offered *Mover para cima* and the last is not offered *Mover para baixo*.
- [ ] Dragging a stage to a new place sends the same single reorder request.
- [ ] *Excluir* sends nothing until confirmed, then one delete.
- [ ] A failed reorder restores the list and shows a message.
- [ ] At 390 px the menu is a sheet, every control is at least 44 px and nothing scrolls sideways.
- [ ] No hardcoded user-facing string; new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [ ] Changed files lint clean; `make test-web` green.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; as `admin`, open a task, add three stages, rename one, reorder by menu and by drag, delete one; reload and confirm the order.
2. Reorder with the keyboard only.
3. Resize to 390 px and repeat one action from the sheet; toggle `NEXT_PUBLIC_LANGUAGE`.
4. `make test-web` and `make lint`; run `check-i18n-coverage.js`.
5. `git diff --stat` confirms only scope-guardrail files changed.
