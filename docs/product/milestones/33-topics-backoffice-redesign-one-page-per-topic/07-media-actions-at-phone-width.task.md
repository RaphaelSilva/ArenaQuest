# Task 07 — Frontend: Media actions at phone width (Phase 3)

**Status:** 📝 Open
**Milestone:** [33 — Topics backoffice redesign: one page per topic](./milestone.md)
**RFC:** [RFC 0029](../../RFCs/0029-topics-backoffice-redesign-one-page-per-topic.md)
**Team:** Frontend Web
**Depends On:** [Task 04](./04-media-and-subtopics-tabs-and-actions-menu.task.md)

## Summary

Make every media action reachable on a phone. Under 640 px a media row shows the title and the file, and one button opens a sheet with *Renomear*, *Mover para cima*, *Mover para baixo*, *Mover para outro tópico…*, *Abrir arquivo* and *Excluir*; a *Reordenar* toggle above the list shows up and down controls on every row, for sorting several items in a row. From 640 px up the row is exactly what it is today. Nothing about how the list saves, reorders or recovers changes — only where its controls sit.

## Dependencies

- [Task 04](./04-media-and-subtopics-tabs-and-actions-menu.task.md) — the *Mídia* tab where the list now lives, and `ActionMenu`, whose sheet this task reuses.
- Existing `apps/web/src/components/admin/MediaList.tsx` and `MoveMediaDialog.tsx`, with `media-list.test.tsx`.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/components/admin/MediaList.tsx` and files split out of it beside it, with `apps/web/src/components/admin/__tests__/media-list.test.tsx`.
  - `apps/web/src/components/admin/ActionMenu.tsx` — only if the sheet needs something it lacks.
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts`.
- **Logic is frozen.** Optimistic reorder, the stale-list reload on a refused reorder, title save on blur and Enter, clearing a title, the move dialog and the delete confirmation keep their behaviour and their requests.
- **The desktop row is frozen.** From 640 px up: drag handle, position, inline title, up and down, *Abrir*, *Mover para…* and *Excluir*, as today.
- **One set of controls at a time.** At any width a row exposes each action once to the keyboard and to assistive technology — no hidden duplicate of the other layout.
- **Touch targets** in the sheet, the row button and the *Reordenar* controls are at least 44 px in both dimensions.
- **`MediaList` is over 400 lines today**; this task may split it into files beside it, and must not let it grow.
- **`MediaUploader` is not touched.**
- **No backend change.** The screen calls the existing admin topic, tag and media routes through `useApiClient()`; `apps/api/**`, `packages/shared/**` and the generated API types stay untouched.
- **App Router conventions.** The admin topic routes are client components; every dynamic route file declares the edge runtime, as the catalog topic routes do. Add no server data fetching.
- **i18n.** No hardcoded user-facing strings under `apps/web/src/{app,components,hooks}/**`. Every label reads from the dictionary; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` must pass.
- **No new dependency.** Dialogs, menus and drag use what `apps/web` already has.
- **File size.** No source file under `admin/topics/` or `components/admin/topics/` exceeds about 300 lines.

## Scope

In:
- The phone-width row: title (the file-name title as fallback), the file line, and the actions button.
- The actions sheet with the six actions; *Renomear* edits the title in place of the inline field and saves or clears it through the same call.
- The *Reordenar* toggle and its per-row up and down controls, sending the same whole-list reorder as today.
- Dictionary keys and component tests for the phone row: each sheet action issues the request the desktop control issues.

Out:
- The upload area and its limits text.
- Video thumbnails or durations in the admin list.
- Any backend change.

## Acceptance Criteria

- [ ] Under 640 px a row shows the title and the file and one actions button; the sheet lists the six actions and closes on Escape and outside tap.
- [ ] *Renomear* from the sheet sends one `PATCH` with the trimmed title; saving it empty sends null and the row falls back to the file-name title.
- [ ] *Mover para cima* and *Mover para baixo* each send one reorder request carrying every media id of the topic in the new order; the first row cannot move up and the last cannot move down.
- [ ] *Reordenar* shows up and down controls on every row and hides them when turned off; several moves in a row leave the list in the order shown.
- [ ] *Mover para outro tópico…* opens the existing move dialog, *Abrir arquivo* opens the file, and *Excluir* asks for confirmation before deleting.
- [ ] A refused reorder reloads the list and shows today's message, in both layouts.
- [ ] From 640 px up the row and every existing assertion of `media-list.test.tsx` are unchanged.
- [ ] At 390 px renaming, reordering and moving a media item to another topic are completed with no horizontal page scroll and every control used is at least 44 px.
- [ ] No hardcoded user-facing string; new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [ ] Changed files lint clean; `make test-web` green.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; as `admin`, open a topic's *Mídia* tab at 390 px with at least four items.
2. From the sheet: rename one, clear another's title, move one up and one down, move one to another topic, open one and delete one.
3. Turn *Reordenar* on, sort three items, turn it off, reload and confirm the order.
4. Widen to 1280 px and confirm the row is the one from before this task.
5. Toggle `NEXT_PUBLIC_LANGUAGE`; `make test-web` and `make lint`; run `check-i18n-coverage.js`.
6. `git diff --stat` confirms only scope-guardrail files changed.
