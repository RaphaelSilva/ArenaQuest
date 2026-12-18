# Task 05 — Frontend: Move topic dialog and sibling reorder (Phase 3)

**Status:** ✅ Done
**Milestone:** [33 — Topics backoffice redesign: one page per topic](./milestone.md)
**RFC:** [RFC 0029](../../RFCs/0029-topics-backoffice-redesign-one-page-per-topic.md)
**Team:** Frontend Web
**Depends On:** [Task 04](./04-media-and-subtopics-tabs-and-actions-menu.task.md)

## Summary

Let the operator move a topic anywhere in the tree without drag and drop, and reorder siblings in one gesture. *Mover para…* opens a dialog — full screen on a phone — that asks for a destination (the root or any live topic) and a position inside it (first, last, or after a named sibling), and sends one move request. In *Subtópicos*, rows can be dragged to a new place and each row menu gains *Mover para cima* and *Mover para baixo*. This is the replacement for the tree's cross-level drag and for the phone *⇅* mode, and it must exist before Task 08 removes them.

## Dependencies

- [Task 04](./04-media-and-subtopics-tabs-and-actions-menu.task.md) — the subtopic rows, their menu and the shell's actions menu.
- `topic-tree.ts` from [Task 01](./01-extract-page-components-and-topic-context.task.md) — descendants and the indented target list.
- The existing call `client.adminTopics.move(id, { newParentId, newSortOrder })`, which raises `WOULD_CYCLE` on a `409`.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/components/admin/topics/**` — `MoveTopicDialog`, the position helper in `topic-tree.ts`, the subtopic list and row, the two menus, and their tests.
  - `apps/web/src/app/(protected)/admin/topics/[id]/subtopics/page.tsx` and its test.
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts`.
- **The position follows the move contract** (RFC 0029, *Current State*): it is the index in the destination's children **with the moved topic taken out**. *No início* is zero, *Depois de {irmão}* is that sibling's index plus one, *No fim* sends no position. The same rule serves the dialog, the drag and the up/down actions, and lives in one pure, tested helper.
- **Archived topics take no part.** They are not offered as destinations, and reordering moves a topic past its neighbouring live sibling.
- **The cycle guard is shown before it is hit.** The topic itself and all its descendants are listed disabled; a `409` still shows today's cycle message and keeps the dialog open.
- **Nothing is sent for a no-op.** *Mover para cá* is disabled while the destination and position equal the current ones.
- **Reordering works without a pointer.** The up and down menu items are the keyboard and touch path; dragging is an addition, with native drag events.
- **A failed reorder is recoverable.** The list returns to the server's order and the operator is told why.
- **Dialog behaviour.** Focus is trapped, Escape and the cancel control close it, focus returns to the control that opened it, and under 640 px it fills the screen.
- **No backend change.** The screen calls the existing admin topic, tag and media routes through `useApiClient()`; `apps/api/**`, `packages/shared/**` and the generated API types stay untouched.
- **App Router conventions.** The admin topic routes are client components; every dynamic route file declares the edge runtime, as the catalog topic routes do. Add no server data fetching.
- **i18n.** No hardcoded user-facing strings under `apps/web/src/{app,components,hooks}/**`. Every label reads from the dictionary; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` must pass.
- **No new dependency.** Dialogs, menus and drag use what `apps/web` already has.
- **File size.** No source file under `admin/topics/` or `components/admin/topics/` exceeds about 300 lines.

## Scope

In:
- `MoveTopicDialog`: a searchable, indented destination list with *Raiz (sem tópico pai)*, the current parent labelled, self and descendants disabled; the position step; *Mover para cá*; success and error feedback.
- The dialog reachable from the shell's actions menu and from each subtopic row menu.
- Drag reordering among siblings in *Subtópicos*, and *Mover para cima* / *Mover para baixo* in the row menu, each sending one move request and refreshing the list.
- The position helper with unit tests, including a move down inside the same parent and a move across parents.
- Dictionary keys and component tests for the request payloads, the disabled targets and the cycle message.

Out:
- Reordering root topics on the start screen — Task 08 mounts the same rows there.
- Removing the tree's drag code and the *⇅* mode — Task 08.
- Moving media between topics — it exists and is untouched.
- Any backend change.

## Acceptance Criteria

- [x] With four siblings, moving the second to *Depois de* the third sends `newSortOrder: 2` with the same `newParentId`, and the list shows it third after the refresh.
- [x] *No início* sends `newSortOrder: 0`; *No fim* sends no `newSortOrder`; choosing *Raiz* sends `newParentId: null`.
- [x] Moving a topic under another parent removes it from the current *Subtópicos* list and it appears in the destination's.
- [x] The topic and each of its descendants are disabled in the destination list; archived topics are absent from it; the current parent is labelled.
- [x] A `409` shows the cycle message and the dialog stays open with the choices kept.
- [x] *Mover para cá* is disabled until the destination or the position differs from the current one.
- [x] *Mover para cima* on the first live sibling and *Mover para baixo* on the last are disabled; every other row can reach any position by keyboard alone.
- [x] Dragging a row to a new place sends one move request with the position the helper computes.
- [x] A failed reorder restores the list and shows a message.
- [x] At 390 px the dialog fills the screen, moving a topic to another parent needs no horizontal scroll, and every control is at least 44 px.
- [x] No hardcoded user-facing string; new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [x] Changed files lint clean; `make test-web` green.
- [x] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; as `admin`, in a topic with four children, move one down by one, to the start and to the end, by menu and by drag; reload and confirm each order.
2. Move a child to another branch and to the root with *Mover para…*, from the row menu and from the shell's menu.
3. Open the dialog on a topic with descendants and confirm they cannot be chosen.
4. Repeat one cross-parent move at 390 px, and one reorder with the keyboard only.
5. Toggle `NEXT_PUBLIC_LANGUAGE`; `make test-web` and `make lint`; run `check-i18n-coverage.js`.
6. `git diff --stat` confirms only scope-guardrail files changed.
