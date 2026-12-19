# Task 06 — Frontend: Topic picker: switcher and prerequisites by title (Phase 3)

**Status:** ✅ Done
**Milestone:** [33 — Topics backoffice redesign: one page per topic](./milestone.md)
**RFC:** [RFC 0029](../../RFCs/0029-topics-backoffice-redesign-one-page-per-topic.md)
**Team:** Frontend Web
**Depends On:** [Task 03](./03-settings-tab.task.md)

## Summary

Add one way to find a topic by name and use it in two places. `TopicPicker` searches the loaded topics by title or tag, ignoring case and accents, and shows each match with its path. In the shell it is *Trocar de tópico*, a dialog that jumps to another topic without going back to the start screen. In *Ajustes* it replaces the field of comma-separated ids: prerequisites are picked by title and shown as chips, while what is stored and sent stays the same list of ids.

## Dependencies

- [Task 03](./03-settings-tab.task.md) — the *Ajustes* tab and its prerequisites section.
- [Task 02](./02-topic-shell-tab-routes-and-content-tab.task.md) — the shell header and the unsaved-changes guard.
- `topic-tree.ts` from Task 01 — a topic's ancestors, for the path shown on each result.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/components/admin/topics/**` — `TopicPicker`, the search helper, the shell header, the prerequisites section, and their tests.
  - `apps/web/src/app/(protected)/admin/topics/[id]/settings/page.tsx` and its test.
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts`.
- **The search runs on the list already loaded** — no request per keystroke and no new endpoint.
- **Matching ignores case and accents**, so a title such as *Chūdan* or *Jō* is found by its plain spelling. The rule lives in one pure, tested helper that Task 08 reuses for the start screen.
- **Prerequisites are still ids on the wire.** The picker changes how they are chosen and shown, not the `prerequisiteIds` body.
- **No id is silently dropped.** An id that matches no loaded topic is shown as a chip carrying the raw id and is kept on save unless the operator removes it.
- **A topic cannot be its own prerequisite**, and a topic already chosen is not offered again. Any other rule stays the API's, and its refusal is shown inline.
- **The switcher opens the chosen topic on *Conteúdo***, and goes through the unsaved-changes guard like any other link.
- **Dialog behaviour.** Focus starts in the search field and is trapped; arrow keys move through results, Enter chooses, Escape closes; under 640 px the dialog fills the screen.
- **No backend change.** The screen calls the existing admin topic, tag and media routes through `useApiClient()`; `apps/api/**`, `packages/shared/**` and the generated API types stay untouched.
- **App Router conventions.** The admin topic routes are client components; every dynamic route file declares the edge runtime, as the catalog topic routes do. Add no server data fetching.
- **i18n.** No hardcoded user-facing strings under `apps/web/src/{app,components,hooks}/**`. Every label reads from the dictionary; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` must pass.
- **No new dependency.** Dialogs, menus and drag use what `apps/web` already has.
- **File size.** No source file under `admin/topics/` or `components/admin/topics/` exceeds about 300 lines.

## Scope

In:
- `TopicPicker` and the search helper, with results showing title, status and path, an empty-result state, and archived topics marked.
- *Trocar de tópico* in the shell, opening the picker in a dialog.
- The prerequisites section of *Ajustes* as chips with titles, an add control that opens the picker, a remove control per chip, and the raw-id chip for unknown ids.
- Dictionary keys; unit tests for the search helper; component tests for the switcher's navigation and the prerequisites request body.

Out:
- The start screen's inline search — Task 08 mounts the same component.
- Any change to how the API validates prerequisites.
- Any backend change.

## Acceptance Criteria

- [x] Typing part of a title, in any case and without its accents, lists the topic with its path; typing a tag name lists the topics carrying that tag.
- [x] A search with no match shows an empty-result message; clearing the field restores the full list.
- [x] Choosing a result in *Trocar de tópico* opens `/admin/topics/{id}` for that topic; with unsaved edits it asks first.
- [x] Adding a prerequisite by title and saving sends `prerequisiteIds` with that topic's id; removing a chip and saving sends the list without it.
- [x] A stored id that matches no loaded topic is shown as a raw-id chip and is still in the body of a save that did not remove it.
- [x] The topic itself and topics already chosen are not offered as prerequisites.
- [x] An API refusal on save is shown inline and the chips stay as chosen.
- [x] The picker is fully usable by keyboard and, at 390 px, fills the screen with results at least 44 px tall.
- [x] No hardcoded user-facing string; new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [x] Changed files lint clean; `make test-web` green.
- [x] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; as `admin`, open a topic, use *Trocar de tópico* to find another by a partial, unaccented title and by a tag.
2. In *Ajustes*, add two prerequisites by title, save, reload and confirm the chips; remove one and save.
3. With the keyboard only, open the picker, move through results and choose one.
4. Resize to 390 px; toggle `NEXT_PUBLIC_LANGUAGE`.
5. `make test-web` and `make lint`; run `check-i18n-coverage.js`.
6. `git diff --stat` confirms only scope-guardrail files changed.
