# Task 01 — Frontend: Shared backoffice components and the written pattern (Phase 1)

**Status:** ✅ Done
**Milestone:** [34 — Tasks backoffice redesign: one page per task](./milestone.md)
**RFC:** [RFC 0030](../../RFCs/0030-tasks-backoffice-redesign-one-page-per-task.md)
**Team:** Frontend Web

## Summary

Give the two backoffice menus one set of building blocks, and write the pattern down. The pieces M33 built under `components/admin/topics/` that know nothing about a topic — the confirm dialog, the toast, the settings section, the id-copy section, the *Escrever / Visualizar* field, the sticky save bar, the archived toggle with its device store, the not-found state and the tab bar — move to `components/admin/shared/`, **with no change to what the topic screens show or do**. The tab bar stops knowing the topic tabs and takes its tab table from the caller. `design-system-spec.md` gains the section that states the *start screen + one page per item* pattern, which the next backoffice menus follow. Every later task of this milestone imports from the shared folder.

## Dependencies

- None — this is the first task of the milestone.
- The topic pages and components delivered by M33 (RFC 0029), and their tests, which are the safety net.
- `apps/web/src/components/admin/ActionMenu.tsx`, `TopicPicker` and `apps/web/src/hooks/use-unsaved-changes-guard.ts`, already generic and left where they are.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/components/admin/shared/**` (new) and its tests.
  - `apps/web/src/components/admin/topics/**`, `apps/web/src/app/(protected)/admin/topics/**` and their tests — only to follow the move: import paths, the tab table passed as a prop, and the Markdown field and save bar taken from the shared pieces.
  - `docs/architecture/web/design-system-spec.md` — one new section.
- **Behaviour is frozen.** No label, layout, request or interaction of the topic screens changes; their existing tests pass with no change to their assertions, apart from an import path.
- **A piece moves only if it has no topic knowledge.** Anything that reads the topic context, the topic tree or a topic route stays under `components/admin/topics/`; when a component mixes both, the generic part is extracted and the topic part keeps calling it.
- **No dictionary key is renamed in this task.** Shared pieces take their labels as props or keep the keys they read today; a neutral key namespace, if wanted, is a later decision.
- **The written pattern names a component for each rule**: start screen with search and a list whose rows are a link plus a menu; one addressable page per item with path, title, status and actions menu; route tabs with the base address always the first tab; a tab holding typed state has its own save, the unsaved indicator and the navigation guard, and every other write saves at once and says so; archived items dimmed, after the live ones, under one toggle; dialogs full screen under 640 px; controls of at least 44 px on a phone.
- **The pattern applies to *Tarefas* only in this milestone.** The section says that every other menu adopts it through its own RFC.
- **No backend change.** The screens call the existing admin task and topic routes through `useApiClient()`; `apps/api/**`, `packages/shared/**` and the generated API types stay untouched.
- **i18n.** No hardcoded user-facing strings under `apps/web/src/{app,components,hooks}/**`. Every label reads from the dictionary; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` must pass.
- **No new dependency.** Dialogs, menus and drag use what `apps/web` already has.

## Scope

In:
- The shared folder with the moved pieces, each with the test it already had or a small new one.
- A tab bar that renders any tab table; the topic pages passing theirs.
- A Markdown field with *Escrever / Visualizar* and a sticky save bar with the unsaved indicator, extracted from the topic content form and used by it.
- The topic screens importing everything from the new place.
- The backoffice pattern section in `design-system-spec.md`.

Out:
- Any task screen — Tasks 02 onward.
- Any visual or behavioural change to the topic screens.
- Moving `ActionMenu`, `TopicPicker` or the unsaved-changes hook.
- Any backend change.

## Acceptance Criteria

- [x] Every test under `admin/topics/**` and `components/admin/topics/**` passes with no change to its assertions.
- [x] The topic screens render the same at 1280 px and 390 px as before this task.
- [x] No file under `components/admin/shared/` imports from `components/admin/topics/`, the topic context or a topic route.
- [x] The shared tab bar renders the four topic tabs from a table passed by the topic shell, and a different table in its own test.
- [x] No dictionary key is added, removed or renamed.
- [x] `design-system-spec.md` has the backoffice pattern section, with the shared component named for each rule and the note that other menus adopt it through their own RFCs.
- [x] Changed files lint clean; `make test-web` green.
- [x] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; as `admin`, walk the topic screens: the start screen, a topic's four tabs, a rename, an archive confirmation, the archived toggle, an unknown topic id. Everything behaves as before.
2. Repeat at 390 px.
3. `make test-web` and `make lint`.
4. Search the shared folder for imports of the topic components or context: none.
5. `git diff --stat` confirms only scope-guardrail files changed, and neither dictionary appears in it.
