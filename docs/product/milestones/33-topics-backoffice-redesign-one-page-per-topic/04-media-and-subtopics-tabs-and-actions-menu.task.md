# Task 04 — Frontend: Mídia and Subtópicos tabs and the topic actions menu (Phase 2)

**Status:** 📝 Open
**Milestone:** [33 — Topics backoffice redesign: one page per topic](./milestone.md)
**RFC:** [RFC 0029](../../RFCs/0029-topics-backoffice-redesign-one-page-per-topic.md)
**Team:** Frontend Web
**Depends On:** [Task 02](./02-topic-shell-tab-routes-and-content-tab.task.md)

## Summary

Add the two tabs that manage what a topic holds, and the menu that acts on the topic itself. *Mídia* (`/admin/topics/{id}/media`) is today's uploader and media list on a tab of their own. *Subtópicos* (`/admin/topics/{id}/subtopics`) lists the topic's children in order, opens them, renames and archives them, and creates a new one. The shell gains an actions menu with *Renomear*, *Novo subtópico*, *Arquivar* and *Copiar ID*. The menu is a small shared component — a popover on a desktop, a sheet on a phone — that Tasks 05 and 07 reuse.

## Dependencies

- [Task 02](./02-topic-shell-tab-routes-and-content-tab.task.md) — the shell and the tab bar.
- Existing `MediaUploader`, `useTopicMediaTarget`, `MediaList` and `MoveMediaDialog`, used as they are.
- The create and confirm dialogs extracted by [Task 01](./01-extract-page-components-and-topic-context.task.md).

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/app/(protected)/admin/topics/[id]/media/page.tsx` and `[id]/subtopics/page.tsx` (new), with their tests.
  - `apps/web/src/components/admin/topics/**` — the subtopic list and row, the rename dialog, the topic actions menu, the tab bar entries.
  - `apps/web/src/components/admin/ActionMenu.tsx` (new) and its test.
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts`.
- **`MediaUploader` and `MediaList` are mounted, not changed.** Their behaviour, limits text and requests stay as they are; phone-width rows are Task 07.
- **The media list loads when its tab opens**, not with the shell, and reloads after an upload, a delete and a move, with today's messages.
- **One menu component.** `ActionMenu` takes a list of labelled actions; it is a button with a popover from 640 px and a bottom sheet below it, closes on Escape and outside click, returns focus to its button, is fully usable by keyboard, and every item is at least 44 px tall.
- **A row is a link plus a menu.** The title opens the child; nothing on a row needs a double click or a double tap.
- **Rows count subtopics only** — the list endpoint returns no media count (RFC 0029, R6).
- **Archived children** are dimmed, sit in a group after the live ones and can be opened; hiding them is Task 08's toggle.
- **Reordering and *Mover para…* are not in this task** — Task 05 adds them to the same rows and menus.
- **No backend change.** The screen calls the existing admin topic, tag and media routes through `useApiClient()`; `apps/api/**`, `packages/shared/**` and the generated API types stay untouched.
- **App Router conventions.** The admin topic routes are client components; every dynamic route file declares the edge runtime, as the catalog topic routes do. Add no server data fetching.
- **i18n.** No hardcoded user-facing strings under `apps/web/src/{app,components,hooks}/**`. Every label reads from the dictionary; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` must pass.
- **No new dependency.** Dialogs, menus and drag use what `apps/web` already has.
- **File size.** No source file under `admin/topics/` or `components/admin/topics/` exceeds about 300 lines.

## Scope

In:
- *Mídia*: the uploader, the media list, loading and error states, and the confirmation after a move to another topic.
- *Subtópicos*: the ordered child list with position, title, number of subtopics and status; *Abrir*; a row menu with *Renomear* and *Arquivar*; *Novo subtópico*; an empty state.
- The shell's actions menu: *Renomear* (a dialog that saves the title alone), *Novo subtópico*, *Arquivar* (today's confirmation) and *Copiar ID*.
- `ActionMenu` with its own test (open, keyboard, Escape, focus return).
- Both tabs registered in the tab bar in the fixed order.
- Dictionary keys and tests for both tabs and the menu.

Out:
- Drag and up/down reordering, and *Mover para…* — Task 05.
- Media row actions at phone width — Task 07.
- Hiding archived topics — Task 08.
- Any backend change.

## Acceptance Criteria

- [ ] `/admin/topics/{id}/media` and `/admin/topics/{id}/subtopics` each open on their tab after a reload; the tab bar reads *Conteúdo*, *Mídia*, *Subtópicos*, *Ajustes*.
- [ ] Opening *Mídia* issues one media list request for that topic; opening *Conteúdo* issues none.
- [ ] Uploading, renaming, reordering, opening, moving and deleting a media item work on the tab exactly as on the old page.
- [ ] *Subtópicos* lists children in their order with position, title, subtopic count and status; a topic with no children shows the empty state and *Novo subtópico*.
- [ ] *Novo subtópico*, from the tab and from the actions menu, creates a child of this topic, which appears last in the list.
- [ ] *Renomear*, from a row menu and from the actions menu, sends a `PATCH` whose body has only `title`.
- [ ] *Arquivar*, from a row menu and from the actions menu, asks with the descendants warning and calls `DELETE` once on confirm.
- [ ] *Copiar ID* puts the topic id on the clipboard.
- [ ] The menu opens, moves and closes by keyboard alone, and returns focus to its button.
- [ ] At 390 px the menu is a sheet, its items are at least 44 px tall and nothing scrolls sideways.
- [ ] No hardcoded user-facing string; new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [ ] Changed files lint clean; `make test-web` green.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; as `admin`, open a topic with children and media. On *Mídia*, upload two files, rename one, reorder, move one to another topic and delete one.
2. On *Subtópicos*, create a child, rename it from its row menu, open it, and archive another.
3. From the shell's menu, rename the topic, add a subtopic and copy the id.
4. Use the menus with the keyboard only; resize to 390 px and repeat one action from the sheet.
5. Toggle `NEXT_PUBLIC_LANGUAGE`; `make test-web` and `make lint`; run `check-i18n-coverage.js`.
6. `git diff --stat` confirms only scope-guardrail files changed.
