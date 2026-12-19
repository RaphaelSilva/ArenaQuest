# Task 08 — Frontend: Start screen; the tree and detail split is removed (Phase 4)

**Status:** ✅ Done
**Milestone:** [33 — Topics backoffice redesign: one page per topic](./milestone.md)
**RFC:** [RFC 0029](../../RFCs/0029-topics-backoffice-redesign-one-page-per-topic.md)
**Team:** Frontend Web
**Depends On:** [Task 03](./03-settings-tab.task.md), [Task 05](./05-move-topic-dialog-and-sibling-reorder.task.md), [Task 06](./06-topic-picker-switcher-and-prerequisites.task.md)

## Summary

Replace the tree with the start screen. `/admin/topics` becomes the place where the operator chooses what to work on: a search over every topic, *Continuar editando* with the topics last opened on this device, the root topics as an ordered list, and *Novo tópico raiz*. Root topics are reordered, renamed, moved and archived from this list, with the same rows and menus as *Subtópicos*. With every capability now living in the new screens, the tree beside the editor, its drag-and-drop code and the phone *⇅* mode are deleted.

## Dependencies

- [Task 05](./05-move-topic-dialog-and-sibling-reorder.task.md) — the reorderable rows and *Mover para…*; the tree cannot be removed before a topic's parent can be changed elsewhere.
- [Task 06](./06-topic-picker-switcher-and-prerequisites.task.md) — `TopicPicker` and its search helper.
- [Task 03](./03-settings-tab.task.md) — every field of the old detail form has its new home.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/app/(protected)/admin/topics/page.tsx` and `__tests__/` — the old page tests are replaced by start-screen tests.
  - `apps/web/src/app/(protected)/admin/topics/[id]/layout.tsx` — only to record the topic as recently opened.
  - `apps/web/src/components/admin/topics/**` — the start screen pieces, the recent-topics and show-archived helpers; the tree, tree row and detail form extracted by Task 01 are deleted.
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts` — new keys added, keys no screen uses any more removed, in both.
- **Nothing is deleted that still has no home.** Before removing a piece of the old page, its row in RFC 0029 *Capability parity* must already work in the new screens.
- **Per-device lists hold ids only.** *Continuar editando* and the show-archived choice live in `localStorage`; a stored id missing from the loaded list is not shown, unreadable or blocked storage behaves as empty, and nothing else about the topic is stored.
- **Archived roots are visible by default** (RFC 0029, R5): dimmed, in a group after the live ones, hidden only by the toggle. The same toggle and stored choice govern *Subtópicos*.
- **Roots are reordered here.** The root list is the same component as the subtopic list, so drag, *Mover para cima / baixo*, *Mover para…*, *Renomear* and *Arquivar* behave identically.
- **The `detail` breakpoint stays** in `globals.css` — other admin screens use it.
- **The address does not change.** `/admin/topics` is still what the sidebar and the admin home link to.
- **No backend change.** The screen calls the existing admin topic, tag and media routes through `useApiClient()`; `apps/api/**`, `packages/shared/**` and the generated API types stay untouched.
- **App Router conventions.** The admin topic routes are client components; every dynamic route file declares the edge runtime, as the catalog topic routes do. Add no server data fetching.
- **i18n.** No hardcoded user-facing strings under `apps/web/src/{app,components,hooks}/**`. Every label reads from the dictionary; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` must pass.
- **No new dependency.** Dialogs, menus and drag use what `apps/web` already has.
- **File size.** No source file under `admin/topics/` or `components/admin/topics/` exceeds about 300 lines.

## Scope

In:
- The start screen: header, search with results and paths, *Continuar editando*, the root list with subtopic counts and statuses, the show-archived toggle, *Novo tópico raiz*, and loading, error-with-retry and no-topics states.
- A new root opens at its address as soon as it is created.
- The shell recording each opened topic, most recent first, capped at a small fixed number.
- The show-archived toggle on *Subtópicos*, sharing the stored choice.
- Deleting the tree and detail split, the drag-and-drop and *⇅* code, the helpers only they used, and their dictionary keys.
- Start-screen tests: search, recents (order, missing id, storage unavailable), root list and reorder, archived group and toggle, create-and-open.

Out:
- A tree-table overview or bulk actions — deferred (RFC 0029, *Alternatives §2*).
- Media counts on rows.
- Any backend change.

## Acceptance Criteria

- [x] `/admin/topics` shows search, *Continuar editando*, the root topics in order and *Novo tópico raiz*; no tree and no editor pane remain at any width.
- [x] Searching by a partial title or a tag lists matches with their paths, and choosing one opens that topic.
- [x] After opening three topics, *Continuar editando* lists them most recent first; an id that no longer exists is not shown; with storage unavailable the section is simply absent.
- [x] Each root row shows its title, status and number of subtopics, opens the topic, and offers the same menu as a subtopic row.
- [x] Reordering roots by drag and by the menu sends one move request with `newParentId: null` and the right position.
- [x] An archived root is dimmed and listed after the live ones; the toggle hides it, the choice survives a reload, and the same choice applies on *Subtópicos*.
- [x] *Novo tópico raiz* creates a root and lands on `/admin/topics/{newId}`.
- [x] With no topics at all, the screen shows an empty state with *Novo tópico raiz*; a failed load shows an error with a retry.
- [x] No drag-and-drop tree code, *⇅* mode or detail-pane form remains in the code base, and no dictionary key is left without a user.
- [x] At 390 px the screen has no horizontal scroll and every control is at least 44 px.
- [x] No hardcoded user-facing string; both dictionaries hold identical keys; `check-i18n-coverage.js` passes.
- [x] Changed files lint clean; `make test-web` green.
- [x] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; as `admin`, open `/admin/topics`, search, open a few topics, return and confirm *Continuar editando*.
2. Reorder two roots, move a root under another topic and back to the root, rename and archive one; hide and show archived, reload.
3. Create a root and confirm it opens.
4. As `content_creator`, confirm the screen works and publishing is still not offered inside a topic.
5. Resize to 390 px; toggle `NEXT_PUBLIC_LANGUAGE`.
6. Search the code base for the removed drag and *⇅* handlers; `make test-web` and `make lint`; run `check-i18n-coverage.js`.
7. `git diff --stat` confirms only scope-guardrail files changed.
