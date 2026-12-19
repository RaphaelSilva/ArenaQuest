# Task 03 — Frontend: Ajustes tab and the task actions menu (Phase 2)

**Status:** 📝 Open
**Milestone:** [34 — Tasks backoffice redesign: one page per task](./milestone.md)
**RFC:** [RFC 0030](../../RFCs/0030-tasks-backoffice-redesign-one-page-per-task.md)
**Team:** Frontend Web
**Depends On:** [Task 02](./02-task-shell-tab-routes-and-content-tab.task.md)

## Summary

Add the *Ajustes* tab at `/admin/tasks/{id}/settings` and the menu that acts on the task itself. *Ajustes* is where a task's status changes — with only the transition the API accepts from the current status on offer — where its id can be read and copied, and where it is archived. A refused publish explains itself with the reasons the API returns. The shell gains an actions menu with *Renomear*, *Arquivar* and *Copiar ID*. Both roles see the same controls: a content creator publishes a task today and keeps doing so.

## Dependencies

- [Task 02](./02-task-shell-tab-routes-and-content-tab.task.md) — the shell, the tab bar and the task context.
- The shared settings section, id-copy section, confirm dialog and toast from [Task 01](./01-shared-backoffice-components-and-pattern.task.md), and `ActionMenu`.
- The status handling of today's page: `TASK_NOT_PUBLISHABLE` with its `reasons`, `INVALID_TRANSITION`, and the `cannotPublish` messages.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/app/(protected)/admin/tasks/[id]/settings/page.tsx` (new) and its tests.
  - `apps/web/src/components/admin/tasks/**` — the settings sections, the rename dialog, the actions menu, the archive flow, the tab table entry.
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts`.
- **Only valid transitions are offered.** The API accepts *draft → published*, *draft → archived*, *published → archived* and *archived → draft*, and nothing else. A draft is offered *Publicar*; an archived task is offered *Mover para rascunho*; a published task is offered neither and reads that it returns to draft through archived. The button today's screen shows on a published task, which the API always refuses, is not carried over.
- **No role distinction.** Nothing is hidden from a content creator (RFC 0030, R2).
- **A status change is saved at once**, as today; the tab has no save bar and holds no typed state.
- **A refused publish keeps the task a draft** and lists every reason returned, using today's messages; an unknown reason is shown as received.
- **Archiving asks first**, with today's confirmation text, from the tab and from the actions menu, and goes through the same call in both places.
- **Sections, not one long form.** Each group has a heading, so a later setting is added without restructuring the tab.
- **A rename saves the title alone**, and an open *Conteúdo* tab follows the new title unless the title field is being edited.
- **No backend change.** The screens call the existing admin task and topic routes through `useApiClient()`; `apps/api/**`, `packages/shared/**` and the generated API types stay untouched.
- **App Router conventions.** The admin task routes are client components; every dynamic route file declares the edge runtime, as the admin topic routes do. Add no server data fetching.
- **i18n.** No hardcoded user-facing strings under `apps/web/src/{app,components,hooks}/**`. Every label reads from the dictionary; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` must pass.
- **Design reference.** `docs/architecture/web/wireframe/project/ArenaQuest Admin Tarefas.html` and the topic pages in production; design tokens only.
- **Touch targets.** Every interactive control is at least 44 px in both dimensions at phone width.
- **No new dependency.** Dialogs, menus and drag use what `apps/web` already has.
- **File size.** No source file under `admin/tasks/` or `components/admin/tasks/` exceeds about 300 lines.

## Scope

In:
- The *Ajustes* route and its entry in the tab bar, last in the order.
- Sections for status (with the publish reasons inline), the task id with a copy button and its confirmation, and *Arquivar* with its confirmation.
- The shell's actions menu: *Renomear* (a dialog that saves the title alone), *Arquivar* and *Copiar ID*.
- After a status change or an archive, the shell refreshes and stays on the task, which shows its new status.
- Dictionary keys and tests: each status case, the publish refusal, copy, archive, rename.

Out:
- Changing who may publish, or any status rule.
- The row menu of the start screen — Task 06.
- Any backend change.

## Acceptance Criteria

- [ ] `/admin/tasks/{id}/settings` opens the tab after a reload, and the tab bar shows it last.
- [ ] A draft offers *Publicar* and no *Mover para rascunho*; an archived task offers *Mover para rascunho*; a published task offers neither and explains the path through archived.
- [ ] *Publicar* sends `PATCH` with `status: 'published'`, for an `admin` and for a `content_creator` alike.
- [ ] A `409 TASK_NOT_PUBLISHABLE` shows each returned reason inline and the status shown stays *Rascunho*.
- [ ] The copy button, in the tab and in the actions menu, puts the task id on the clipboard and confirms it.
- [ ] *Arquivar*, from the tab and from the actions menu, asks for confirmation, calls `DELETE /admin/tasks/{id}` once on confirm, and the task then shows as archived; an archived task is not offered *Arquivar*.
- [ ] *Renomear* sends a `PATCH` whose body has only `title`, and the shell shows the new title.
- [ ] The tab and the menu are usable at 390 px and by keyboard alone.
- [ ] No hardcoded user-facing string; new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [ ] Changed files lint clean; `make test-web` green.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; as `admin`, try to publish a draft with no stage and read the reasons; add what is missing (old screen) and publish; archive it; move it back to draft.
2. As `content_creator`, publish a draft task.
3. From the shell's menu, rename the task and copy its id.
4. Use the menu with the keyboard only; resize to 390 px; toggle `NEXT_PUBLIC_LANGUAGE`.
5. `make test-web` and `make lint`; run `check-i18n-coverage.js`.
6. `git diff --stat` confirms only scope-guardrail files changed.
