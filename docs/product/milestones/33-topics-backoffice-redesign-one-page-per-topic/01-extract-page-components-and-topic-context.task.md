# Task 01 — Frontend: Extract the topics page into components, tree helpers and a topic context (Phase 1)

**Status:** 📝 Open
**Milestone:** [33 — Topics backoffice redesign: one page per topic](./milestone.md)
**RFC:** [RFC 0029](../../RFCs/0029-topics-backoffice-redesign-one-page-per-topic.md)
**Team:** Frontend Web

## Summary

Split the single 1,080-line admin topics page into small components, a module of tree helpers and a topic context, **with no change to what the operator sees or can do**. After this task the page still shows the tree beside the editor and every existing test passes untouched; what changes is that the list of topics is loaded once by a provider, the tree maths lives in one tested module, and the create, confirm, tree and detail pieces are separate files. Every later task of this milestone builds on these pieces instead of on the monolith.

## Dependencies

- None — this is the first task of the milestone.
- Existing `apps/web/src/app/(protected)/admin/topics/page.tsx` and its two test files.
- Existing `mediaMoveTargets` in `apps/web/src/components/admin/MoveMediaDialog.tsx`, which already walks the topic tree for the media move dialog.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/app/(protected)/admin/topics/page.tsx`.
  - `apps/web/src/components/admin/topics/**` (new) — the tree, the tree row, the detail form, the create dialog, the confirm dialog, the toast, `topic-tree.ts`, and their tests.
  - `apps/web/src/context/admin-topic-context.tsx` (new) and its test.
  - `apps/web/src/components/admin/MoveMediaDialog.tsx` — only to take its tree walk from the shared helper; its exported names stay.
- **Behaviour is frozen.** No label, layout, request or interaction changes — including the drag-and-drop move and the phone *⇅* mode, which are deleted later by Task 08 and are not worth fixing here.
- **The two existing page tests are the safety net.** `topics-page.test.tsx` and `topics-page-publish.test.tsx` are not edited, apart from an import path if a file moved.
- **One tree module.** `topic-tree.ts` is pure (no React, no client): building the tree, a topic's ancestors, children, siblings and descendants, and the indented list of move targets. A topic whose parent is missing is treated as a root, as today.
- **The context owns the list.** It exposes the loaded topics, the loading and error states and `refresh`, and derives the current topic, its ancestors, children and siblings from an id. It issues one `GET /admin/topics` per mount and one per `refresh`.
- **No dictionary change** — nothing user-facing is added.
- **No backend change.** The screen calls the existing admin topic, tag and media routes through `useApiClient()`; `apps/api/**`, `packages/shared/**` and the generated API types stay untouched.
- **App Router conventions.** The admin topic routes are client components; every dynamic route file declares the edge runtime, as the catalog topic routes do. Add no server data fetching.
- **i18n.** No hardcoded user-facing strings under `apps/web/src/{app,components,hooks}/**`. Every label reads from the dictionary; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` must pass.
- **No new dependency.** Dialogs, menus and drag use what `apps/web` already has.
- **File size.** No source file under `admin/topics/` or `components/admin/topics/` exceeds about 300 lines.

## Scope

In:
- The page reduced to composition: provider, header, tree pane, detail pane, dialogs.
- `topic-tree.ts` with unit tests for every helper, including an orphan topic, an archived branch and a three-level tree.
- `AdminTopicContext` with a test that proves one list request per mount and a fresh one per `refresh`.
- The media move dialog reading its targets from the shared helper, with its existing test still green.

Out:
- Any new route, tab or visual change — Tasks 02 onward.
- Fixing the *move after* position sent by the drag code — the code is removed by Task 08 and the correct rule arrives with Task 05.
- Any backend change.

## Acceptance Criteria

- [ ] `topics-page.test.tsx`, `topics-page-publish.test.tsx` and `move-media-dialog.test.tsx` pass with no change to their assertions.
- [ ] The page renders the same tree, detail form, dialogs and toasts as before; a side-by-side check at 1280 px and 390 px shows no difference.
- [ ] `topic-tree.ts` has unit tests covering ancestors, children in order, siblings, descendants, move targets and the orphan-as-root rule.
- [ ] Mounting the page issues exactly one `GET /admin/topics`; each successful write issues one more.
- [ ] `page.tsx` and every new file are under about 300 lines.
- [ ] No dictionary key is added, removed or renamed.
- [ ] Changed files lint clean; `make test-web` green.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; as `admin`, walk the current screen: create a root and a child, rename inline, drag a topic under another parent, archive one, edit and save the detail form, upload and move a media item. Everything behaves as before.
2. Repeat the phone path at 390 px: select a topic, go back, use the *⇅* mode.
3. `make test-web` and `make lint`.
4. `git diff --stat` confirms only scope-guardrail files changed, and neither dictionary appears in it.
