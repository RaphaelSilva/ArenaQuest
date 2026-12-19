# Task 05 — Frontend: Tópicos tab and the stage topics picker (Phase 3)

**Status:** ✅ Done
**Milestone:** [34 — Tasks backoffice redesign: one page per task](./milestone.md)
**RFC:** [RFC 0030](../../RFCs/0030-tasks-backoffice-redesign-one-page-per-task.md)
**Team:** Frontend Web
**Depends On:** [Task 04](./04-stages-tab.task.md)

## Summary

Link topics by name instead of ticking a grid of checkboxes. The *Tópicos* tab at `/admin/tasks/{id}/topics` shows the topics linked to the task as chips with their path and a remove control, and *Adicionar tópico* opens the topic picker M33 built — search by title or tag, ignoring case and accents, each result with its path. The same picker serves *Tópicos da etapa…* in the row menu of *Etapas*, where a stage's own topics are chosen in a dialog. What is stored and sent stays the same lists of topic ids, and every change is saved at once.

## Dependencies

- [Task 04](./04-stages-tab.task.md) — the stage rows and their menu.
- [Task 02](./02-task-shell-tab-routes-and-content-tab.task.md) — the task context, which already holds the topic list.
- `TopicPicker`, its dialog and `topic-tree`'s ancestors helper from M33.
- Existing `client.adminTasks.setTaskTopics` and `setStageTopics`, the `LINKED_TOPIC_NOT_PUBLISHED` refusal, and the behaviour of `components/tasks/task-topic-picker.tsx` and of the stage editor's topic list.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/app/(protected)/admin/tasks/[id]/topics/page.tsx` (new) and its tests.
  - `apps/web/src/components/admin/tasks/**` — the linked-topics list, the stage topics dialog, the stage row menu, the tab table entry.
  - `apps/web/src/components/admin/topics/TopicPicker.tsx` and `TopicPickerDialog.tsx` — only if a prop they lack is needed; their topic behaviour and tests stay as they are.
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts`.
- **`task-topic-picker.tsx` and `stage-editor.tsx` are not modified**; the old list page mounts them until Task 06 deletes them.
- **The search runs on the topic list already loaded** by the shell — no request per keystroke.
- **Today's offer rules are kept, one per list.** For the task's topics: archived topics are not offered, and a draft topic is offered only while the task is a draft. For a stage's topics: only archived topics are left out, as the stage editor does today. In both, a topic already linked is not offered again.
- **Still ids on the wire.** Each change sends the full new list of topic ids, for the task or for the stage, as today.
- **No id is silently dropped.** A linked id that matches no loaded topic is shown as a chip carrying the raw id and stays in the list unless the operator removes it.
- **A refusal is shown inline** with today's message and the chips return to the saved list.
- **Dialog behaviour** is the picker dialog's: focus starts in the search field and is trapped, Escape closes, and under 640 px it fills the screen.
- **No backend change.** The screens call the existing admin task and topic routes through `useApiClient()`; `apps/api/**`, `packages/shared/**` and the generated API types stay untouched.
- **App Router conventions.** The admin task routes are client components; every dynamic route file declares the edge runtime, as the admin topic routes do. Add no server data fetching.
- **i18n.** No hardcoded user-facing strings under `apps/web/src/{app,components,hooks}/**`. Every label reads from the dictionary; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` must pass.
- **Design reference.** `docs/architecture/web/wireframe/project/ArenaQuest Admin Tarefas.html` and the topic pages in production; design tokens only.
- **Touch targets.** Every interactive control is at least 44 px in both dimensions at phone width.
- **No new dependency.** Dialogs, menus and drag use what `apps/web` already has.
- **File size.** No source file under `admin/tasks/` or `components/admin/tasks/` exceeds about 300 lines.

## Scope

In:
- The *Tópicos* route and its entry in the tab bar, third in the order.
- The linked topics as chips with title, path and a remove control; *Adicionar tópico*; an empty state.
- *Tópicos da etapa…* in the stage row menu: a dialog listing the stage's topics with the same add and remove gestures.
- The linked-topic count of each stage row following a change.
- Dictionary keys and tests for the request bodies, the offer rule, the unknown id and the refusal.

Out:
- Any change to how the topic screens use the picker.
- Any change to what the API validates.
- Any backend change.

## Acceptance Criteria

- [x] `/admin/tasks/{id}/topics` opens the tab after a reload; the tab bar reads *Conteúdo*, *Etapas*, *Tópicos*, *Ajustes*.
- [x] Adding a topic found by a partial, unaccented title sends `POST /admin/tasks/{id}/topics` with the previous ids plus the new one; removing a chip sends the list without it.
- [x] With a published task, a draft topic is absent from the picker; with a draft task it is offered. A topic already linked is never offered.
- [x] A linked id that matches no loaded topic is shown as a raw-id chip and is still in the body of a change that did not remove it.
- [x] A `LINKED_TOPIC_NOT_PUBLISHED` refusal shows today's message and the chips show the saved list.
- [x] *Tópicos da etapa…* adds and removes a stage's topics with one stage-topics request per change, and the row's count follows.
- [x] The picker is usable by keyboard alone and, at 390 px, fills the screen with results at least 44 px tall.
- [x] No hardcoded user-facing string; new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [x] Changed files lint clean; `make test-web` green.
- [x] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; as `admin`, open a task, add two topics by title and one by tag, remove one, reload and confirm the chips.
2. Publish the task (or use a published one) and confirm a draft topic is no longer offered.
3. In *Etapas*, open *Tópicos da etapa…*, add and remove a topic and confirm the row's count.
4. Use the picker with the keyboard only; resize to 390 px; toggle `NEXT_PUBLIC_LANGUAGE`.
5. `make test-web` and `make lint`; run `check-i18n-coverage.js`.
6. `git diff --stat` confirms only scope-guardrail files changed.
